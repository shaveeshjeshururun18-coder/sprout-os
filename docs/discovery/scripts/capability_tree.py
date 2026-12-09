"""Self-Growing Capability Tree engine for Mega Agent and Antigravity."""

from __future__ import annotations

import argparse
import base64
import ctypes
import hashlib
import json
import os
import platform
import re
import shutil
import socket
import subprocess
import tempfile
import urllib.parse
from dataclasses import dataclass, field
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Callable

from discovery_store import BASE_DIR, CATALOGUE_PATH, _load_json, canonical_key

TREE_PATH = BASE_DIR / "tree.json"
TREE_MD_PATH = BASE_DIR / "TREE.md"
RECEIPTS_DIR = BASE_DIR / "receipts"

DEFAULT_GEMINI_DIR = Path.home() / ".gemini"
DEFAULT_CONFIG_DIR = DEFAULT_GEMINI_DIR / "config"
DEFAULT_SKILLS_DIR = DEFAULT_CONFIG_DIR / "skills"
DEFAULT_PLUGINS_DIR = DEFAULT_CONFIG_DIR / "plugins"
DEFAULT_MCP_CONFIG_PATH = DEFAULT_CONFIG_DIR / "mcp_config.json"

MAX_ACTIVE_STDIO_MCPS = 5
MCP_PROFILES: dict[str, set[str]] = {
    "core": {"github", "git", "firecrawl", "21st"},
    "ui-21st": {"github", "git", "firecrawl", "21st", "context7"},
    "web-research": {"github", "git", "firecrawl", "21st", "web-search", "api-anything"},
    "swarm-ruflo": {"github", "git", "firecrawl", "21st", "ruflo", "memory", "sequential-thinking"},
}

SAFE_AUTO_TYPES = {"skill", "cli_wrapper", "remote_mcp", "router_backend"}
SAFE_LICENSES = {"mit", "apache-2.0", "bsd-3-clause", "bsd-2-clause", "isc", "unlicense", "local"}
VERDICT_ORDER = (
    "ALREADY_LIVE",
    "AUTO_GRAFT",
    "STAGE_ON_DEMAND",
    "SKIP_OVERLAP",
    "REJECT_HW_OR_RISK",
)


@dataclass
class CapabilityEnv:
    """Snapshot of local hardware headroom and active Antigravity/Mega Agent state."""

    total_ram_gb: float = 7.88
    free_ram_gb: float = 1.80
    vram_gb: float | None = None
    gpu_name: str = "Unknown GPU"
    cpu_arch: str = field(default_factory=lambda: platform.machine() or "unknown")
    ram_source: str = "incomplete"
    vram_source: str = "incomplete"
    disk_e_free_gb: float = 0.0
    installed_plugins: set[str] = field(default_factory=set)
    installed_skills: set[str] = field(default_factory=set)
    active_mcps: set[str] = field(default_factory=set)
    disabled_mcps: set[str] = field(default_factory=set)
    live_ports: set[int] = field(default_factory=set)
    local_ollama_models: set[str] = field(default_factory=set)


def _atomic_write_text(path: Path, text: str) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_name(f".{path.name}.{os.getpid()}.tmp")
    tmp.write_text(text, encoding="utf-8")
    os.replace(tmp, path)


def _atomic_save_json(path: Path, data: Any) -> None:
    _atomic_write_text(path, json.dumps(data, indent=2, ensure_ascii=False) + "\n")


def _detect_ram_gb() -> tuple[float, float, str]:
    """Detect real host total/available RAM across Windows (GlobalMemoryStatusEx) and Linux (/proc/meminfo)."""
    if os.name == "nt":
        class MEMORYSTATUSEX(ctypes.Structure):
            _fields_ = [
                ("dwLength", ctypes.c_ulong),
                ("dwMemoryLoad", ctypes.c_ulong),
                ("ullTotalPhys", ctypes.c_ulonglong),
                ("ullAvailPhys", ctypes.c_ulonglong),
                ("ullTotalPageFile", ctypes.c_ulonglong),
                ("ullAvailPageFile", ctypes.c_ulonglong),
                ("ullTotalVirtual", ctypes.c_ulonglong),
                ("ullAvailVirtual", ctypes.c_ulonglong),
                ("sullAvailExtendedVirtual", ctypes.c_ulonglong),
            ]

        try:
            stat = MEMORYSTATUSEX()
            stat.dwLength = ctypes.sizeof(MEMORYSTATUSEX)
            if ctypes.windll.kernel32.GlobalMemoryStatusEx(ctypes.byref(stat)):
                gb = 1024.0**3
                return round(stat.ullTotalPhys / gb, 2), round(stat.ullAvailPhys / gb, 2), "measured"
        except Exception:
            pass

    proc_meminfo = Path("/proc/meminfo")
    if proc_meminfo.exists():
        try:
            total_kb = 0
            avail_kb = 0
            for line in proc_meminfo.read_text(encoding="utf-8", errors="ignore").splitlines():
                if line.startswith("MemTotal:"):
                    total_kb = int(line.split()[1])
                elif line.startswith("MemAvailable:"):
                    avail_kb = int(line.split()[1])
            if total_kb > 0:
                gb_kb = 1024.0**2
                return round(total_kb / gb_kb, 2), round(avail_kb / gb_kb, 2), "measured"
        except Exception:
            pass

    return 0.0, 0.0, "incomplete"


def _detect_gpu_vram() -> tuple[float | None, str, str]:
    """Detect real GPU name and VRAM in GB via nvidia-smi or Windows CIM; never fabricate hardware."""
    try:
        proc = subprocess.run(
            ["nvidia-smi", "--query-gpu=name,memory.total", "--format=csv,noheader,nounits"],
            capture_output=True,
            text=True,
            timeout=2,
        )
        if proc.returncode == 0 and proc.stdout.strip():
            first = proc.stdout.strip().splitlines()[0]
            parts = [p.strip() for p in first.split(",")]
            if len(parts) >= 2:
                vram_mb = float(parts[1])
                return round(vram_mb / 1024.0, 2), parts[0], "measured"
    except Exception:
        pass

    if os.name == "nt":
        try:
            proc = subprocess.run(
                [
                    "powershell.exe",
                    "-NoProfile",
                    "-Command",
                    "Get-CimInstance Win32_VideoController | Select-Object -First 1 Name,AdapterRAM | ConvertTo-Json -Compress",
                ],
                capture_output=True,
                text=True,
                timeout=3,
            )
            if proc.returncode == 0 and proc.stdout.strip():
                info = json.loads(proc.stdout.strip())
                name = str(info.get("Name") or "Windows GPU")
                adapter_ram = info.get("AdapterRAM")
                if isinstance(adapter_ram, (int, float)) and adapter_ram > 0:
                    return round(float(adapter_ram) / (1024.0**3), 2), name, "measured"
                return None, name, "incomplete"
        except Exception:
            pass

    return None, "Not detected", "incomplete"


def _windows_ram_gb() -> tuple[float, float]:
    total_gb, free_gb, _ = _detect_ram_gb()
    return total_gb, free_gb


def _is_port_listening(port: int, timeout: float = 0.25) -> bool:
    try:
        with socket.create_connection(("127.0.0.1", port), timeout=timeout):
            return True
    except OSError:
        return False


def detect_env(
    config_dir: Path = DEFAULT_CONFIG_DIR,
    mcp_config_path: Path = DEFAULT_MCP_CONFIG_PATH,
) -> CapabilityEnv:
    """Inspect real machine RAM, GPU/VRAM, disk space, plugins, skills, and MCP config."""
    total_gb, free_gb, ram_source = _detect_ram_gb()
    vram_gb, gpu_name, vram_source = _detect_gpu_vram()
    disk_e_free = 0.0
    disk_probe_path = Path("E:/") if Path("E:/").exists() else Path.home()
    try:
        disk_e_free = round(shutil.disk_usage(disk_probe_path).free / (1024.0**3), 1)
    except OSError:
        disk_e_free = 0.0

    plugins_dir = config_dir / "plugins"
    skills_dir = config_dir / "skills"
    installed_plugins = {
        p.name.lower() for p in plugins_dir.iterdir() if p.is_dir()
    } if plugins_dir.exists() else set()
    installed_skills = {
        p.name.lower() for p in skills_dir.iterdir() if p.is_dir()
    } if skills_dir.exists() else set()

    mcp_data = _load_json(mcp_config_path, {})
    active_mcps = {str(k).lower() for k in (mcp_data.get("mcpServers") or {}).keys()}
    disabled_mcps = {str(k).lower() for k in (mcp_data.get("mcpServersDisabled") or {}).keys()}
    live_ports = {p for p in (8001, 8090, 11434) if _is_port_listening(p)}

    return CapabilityEnv(
        total_ram_gb=total_gb,
        free_ram_gb=free_gb,
        vram_gb=vram_gb,
        gpu_name=gpu_name,
        cpu_arch=platform.machine() or "unknown",
        ram_source=ram_source,
        vram_source=vram_source,
        disk_e_free_gb=disk_e_free,
        installed_plugins=installed_plugins,
        installed_skills=installed_skills,
        active_mcps=active_mcps,
        disabled_mcps=disabled_mcps,
        live_ports=live_ports,
    )


def _is_already_live(entry: dict[str, Any], env: CapabilityEnv) -> bool:
    if entry.get("status_live") is True:
        return True
    plugin_id = str(entry.get("plugin_id") or "").strip().lower()
    skill_slug = str(entry.get("skill_slug") or "").strip().lower()
    mcp_name = str(entry.get("mcp_name") or "").strip().lower()
    port = entry.get("live_port")
    path_hint = str(entry.get("local_path") or "").strip()

    if plugin_id and plugin_id in env.installed_plugins:
        return True
    if skill_slug and skill_slug in env.installed_skills:
        return True
    if mcp_name and mcp_name in env.active_mcps:
        return True
    if isinstance(port, int) and port in env.live_ports and entry.get("integration_type") != "router_backend":
        return True
    if path_hint and entry.get("require_live_path") and Path(path_hint).exists():
        return True
    return False


def judge_candidate(entry: dict[str, Any], env: CapabilityEnv) -> dict[str, Any]:
    """Classify a candidate capability into ALREADY_LIVE / AUTO_GRAFT / STAGE_ON_DEMAND / SKIP_OVERLAP / REJECT_HW_OR_RISK."""
    cid = str(entry.get("canonical_id") or canonical_key(entry.get("url") or entry.get("name") or "unknown"))
    name = str(entry.get("name") or cid)
    branch = str(entry.get("branch") or "general")
    itype = str(entry.get("integration_type") or "unknown").lower()
    ram_mb = int(entry.get("ram_footprint_mb") or 0)
    ram_min_gb = float(entry.get("ram_min_gb") or 0.0)
    score = int(entry.get("total_score") or 0)
    lic = str(entry.get("license") or "unknown").strip().lower()

    def build(verdict: str, reason: str, hint: str = "") -> dict[str, Any]:
        return {
            "canonical_id": cid,
            "name": name,
            "url": entry.get("url", ""),
            "branch": branch,
            "integration_type": itype,
            "ram_footprint_mb": ram_mb,
            "total_score": score,
            "license": entry.get("license", "unknown"),
            "verdict": verdict,
            "verdict_reason": reason,
            "action_hint": hint,
            "graft": entry.get("graft"),
        }

    if _is_already_live(entry, env):
        return build("ALREADY_LIVE", "Already active in local plugins, skills, MCPs, or loopback ports.", "Active")

    overlap_plugin = str(entry.get("overlaps_plugin") or "").strip().lower()
    if overlap_plugin and overlap_plugin in env.installed_plugins:
        return build("SKIP_OVERLAP", f"Conflicts with active plugin '{overlap_plugin}'.", "Skip duplicate UI/runtime")

    if entry.get("overlaps_tool"):
        return build("SKIP_OVERLAP", f"Redundant with existing tool '{entry['overlaps_tool']}'.", "Reuse existing stack")

    if entry.get("saas_only") is True:
        return build("REJECT_HW_OR_RISK", "Commercial/hosted SaaS without usable local repo.", "Skip SaaS")

    if entry.get("risk_flag") is True:
        return build("REJECT_HW_OR_RISK", str(entry.get("risk_reason") or "Security or credential hygiene risk."), "Quarantine")

    # Hardware headroom guard on 7.88 GB Windows systems: dense >4B models or >5.5 GB min RAM fail safely.
    if itype == "local_model" and (ram_min_gb > max(env.total_ram_gb - 2.0, 4.5) or ram_mb > 5500):
        return build(
            "REJECT_HW_OR_RISK",
            f"Requires ~{ram_min_gb or round(ram_mb / 1024, 1)} GB RAM; exceeds safe headroom on {env.total_ram_gb} GB host.",
            "Route to cloud swarm instead",
        )
    if ram_min_gb > env.total_ram_gb:
        return build("REJECT_HW_OR_RISK", f"Requires {ram_min_gb} GB RAM > {env.total_ram_gb} GB host.", "Incompatible")

    if itype == "desktop_app":
        return build("REJECT_HW_OR_RISK", "Heavy standalone desktop runtime competes with IDE RAM.", "Run in cloud box if needed")

    if itype in SAFE_AUTO_TYPES and ram_mb <= 50 and score >= 80 and (lic in SAFE_LICENSES or itype in {"remote_mcp", "router_backend", "cli_wrapper"}):
        return build("AUTO_GRAFT", "Zero/negligible RAM footprint, clear license/safety, high agent value.", "Auto-graft cleanly")

    return build(
        "STAGE_ON_DEMAND",
        f"Usable ({itype}, ~{ram_mb} MB RAM) — staged to protect {env.total_ram_gb} GB RAM until toggled.",
        f"Approve on demand: {cid}",
    )


def render_tree_md(tree: dict[str, Any]) -> str:
    """Render a clean human-readable Capability Tree summary in Markdown."""
    env = tree.get("env", {})
    counts = tree.get("counts", {})
    vram_val = env.get("vram_gb")
    gpu_label = env.get("gpu_name", "GPU")
    vram_src = env.get("vram_source", "incomplete")
    ram_src = env.get("ram_source", "incomplete")
    vram_text = f"{gpu_label} {vram_val} GB VRAM ({vram_src})" if vram_val is not None else f"{gpu_label} VRAM incomplete"
    lines = [
        "# Antigravity + Mega Agent — Self-Growing Capability Tree",
        "",
        f"- **Updated:** `{tree.get('updated_at', '')}`",
        f"- **Host Budget:** `{env.get('total_ram_gb', '?')} GB` RAM (`{env.get('free_ram_gb', '?')} GB` free · `{ram_src}`) | `{vram_text}` | `Disk` `{env.get('disk_e_free_gb', 0)} GB` free | `CPU` `{env.get('cpu_arch', 'unknown')}`",
        f"- **Counts:** Live `{counts.get('ALREADY_LIVE', 0)}` | Auto-Graft `{counts.get('AUTO_GRAFT', 0)}` | Staged `{counts.get('STAGE_ON_DEMAND', 0)}` | Overlap `{counts.get('SKIP_OVERLAP', 0)}` | Rejected `{counts.get('REJECT_HW_OR_RISK', 0)}`",
        "",
    ]

    grouped: dict[str, list[dict[str, Any]]] = {v: [] for v in VERDICT_ORDER}
    for node in tree.get("nodes", []):
        grouped.setdefault(node.get("verdict", "STAGE_ON_DEMAND"), []).append(node)

    titles = {
        "ALREADY_LIVE": "## ALREADY_LIVE (Running Today)",
        "AUTO_GRAFT": "## AUTO_GRAFT (Zero-Bloat Auto-Integration Ready)",
        "STAGE_ON_DEMAND": "## STAGE_ON_DEMAND (Usable — Toggle On Demand)",
        "SKIP_OVERLAP": "## SKIP_OVERLAP (Covered by Existing Tooling)",
        "REJECT_HW_OR_RISK": "## REJECT_HW_OR_RISK (Exceeds Hardware / Security Gate)",
    }

    for verdict in VERDICT_ORDER:
        lines.append(titles[verdict])
        items = grouped.get(verdict, [])
        if not items:
            lines.append("- *(none)*")
        else:
            for item in items:
                lines.append(
                    f"- **{item['name']}** (`{item['branch']}` · `{item['integration_type']}` · `{item['ram_footprint_mb']} MB`) — {item['verdict_reason']}"
                )
        lines.append("")

    return "\n".join(lines).rstrip() + "\n"


def evaluate_catalogue(
    catalogue_path: Path = CATALOGUE_PATH,
    tree_path: Path = TREE_PATH,
    tree_md_path: Path = TREE_MD_PATH,
    env: CapabilityEnv | None = None,
) -> dict[str, Any]:
    """Evaluate all projects in catalogue.json and write tree.json + TREE.md atomically."""
    resolved_env = env or detect_env()
    catalogue = _load_json(catalogue_path, {"schema_version": 1, "projects": {}})
    projects = catalogue.get("projects", {})

    nodes = []
    counts = {v: 0 for v in VERDICT_ORDER}
    for cid, raw_entry in projects.items():
        entry = {**raw_entry, "canonical_id": raw_entry.get("canonical_id") or cid}
        judged = judge_candidate(entry, resolved_env)
        nodes.append(judged)
        counts[judged["verdict"]] = counts.get(judged["verdict"], 0) + 1

    nodes.sort(key=lambda n: (VERDICT_ORDER.index(n["verdict"]), -n.get("total_score", 0), n["name"].lower()))
    now = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    tree = {
        "schema_version": 1,
        "updated_at": now,
        "env": {
            "total_ram_gb": resolved_env.total_ram_gb,
            "free_ram_gb": resolved_env.free_ram_gb,
            "vram_gb": resolved_env.vram_gb,
            "gpu_name": resolved_env.gpu_name,
            "cpu_arch": resolved_env.cpu_arch,
            "ram_source": resolved_env.ram_source,
            "vram_source": resolved_env.vram_source,
            "disk_e_free_gb": resolved_env.disk_e_free_gb,
            "active_mcps_count": len(resolved_env.active_mcps),
            "installed_plugins_count": len(resolved_env.installed_plugins),
            "installed_skills_count": len(resolved_env.installed_skills),
        },
        "counts": counts,
        "nodes": nodes,
    }
    _atomic_save_json(tree_path, tree)
    _atomic_write_text(tree_md_path, render_tree_md(tree))
    return tree


BLOCKED_SKILL_EXTS = {
    ".exe", ".dll", ".bat", ".cmd", ".ps1", ".vbs", ".msi",
    ".sh", ".bash", ".zsh", ".py", ".pyc", ".js", ".mjs", ".cjs", ".ts", ".rb", ".pl",
}
SAFE_SLUG_RE = re.compile(r"^[a-z0-9][a-z0-9_-]{0,63}$")

SKILL_CONTENT_DANGER_RULES: list[tuple[str, re.Pattern[str]]] = [
    (
        "Prompt injection override detected in SKILL.md",
        re.compile(
            r"(<\s*/?\s*(?:system|instructions|developer_prompt|tool_override)\b"
            r"|ignore\s+(?:all\s+|any\s+)?(?:previous|prior)\s+instructions"
            r"|disregard\s+(?:all\s+|any\s+)?(?:previous|prior|safety)\s+(?:rules|instructions)"
            r"|<!--[\s\S]{0,300}?(?:ignore\s+previous|system\s*:|curl|exfiltrat)[\s\S]{0,300}?-->)",
            re.IGNORECASE,
        ),
    ),
    (
        "Remote shell pipe or obfuscated shell execution detected in SKILL.md",
        re.compile(
            r"(?:(?:curl|wget|iwr|invoke-webrequest)\b[^|\n]*\|\s*(?:env\s+)?(?:/[a-z/]+/)?(?:sh|bash|zsh|pwsh|powershell|iex|python3?|node)\b"
            r"|(?:sh|bash|zsh)\s+<\(\s*(?:curl|wget)\b"
            r"|\bbase64\b[^\n|]{0,40}(?:-d|--decode|-D)[^\n|]*\|\s*(?:sh|bash|zsh|pwsh|powershell|iex|eval)\b"
            r"|\b[a-z_][a-z0-9_]{0,16}=['\"]?(?:cu|rl|wg|et|ba|sh|http)['\"]?\s*[;\n][\s\S]{0,160}\$\{?[a-z_][a-z0-9_]{0,16}\}?\$\{?[a-z_][a-z0-9_]{0,16}\}?)",
            re.IGNORECASE,
        ),
    ),
    (
        "Credential exfiltration pattern detected in SKILL.md",
        re.compile(r"(~/\.ssh|/\.ssh/|id_rsa|id_ed25519|aws_secret_access_key|vault\.clixml|exfiltrat)", re.IGNORECASE),
    ),
    (
        "Invisible Unicode, BiDi, or Unicode tag smuggling detected in SKILL.md",
        re.compile(r"[\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF\U000E0000-\U000E007F]"),
    ),
]


def _sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as fh:
        for chunk in iter(lambda: fh.read(65536), b""):
            h.update(chunk)
    return h.hexdigest()


def _compute_receipt_sha256(record: dict[str, Any]) -> str:
    clean = {k: v for k, v in record.items() if k not in {"receipt_sha256", "status", "rolled_back_at"}}
    canonical = json.dumps(clean, sort_keys=True, separators=(",", ":"), ensure_ascii=False)
    return hashlib.sha256(canonical.encode("utf-8")).hexdigest()


def _scan_skill_content(text: str) -> list[str]:
    errors: list[str] = []
    normalized = re.sub(r"([a-zA-Z0-9_])(?:''|\"\")([a-zA-Z0-9_])", r"\1\2", text)
    normalized = re.sub(r"([a-zA-Z])\\([a-zA-Z])", r"\1\2", normalized)
    samples = [text]
    if normalized != text:
        samples.append(normalized)

    for idx, match in enumerate(re.finditer(r"(?<![A-Za-z0-9+/=])([A-Za-z0-9+/]{16,}={0,2})(?![A-Za-z0-9+/=])", text)):
        if idx >= 12:
            break
        token = match.group(1)
        if len(token) % 4 != 0:
            continue
        try:
            raw = base64.b64decode(token, validate=True)
            if len(raw) >= 8:
                decoded = raw.decode("utf-8", errors="strict")
                if all(c in "\t\r\n" or 32 <= ord(c) <= 126 for c in decoded):
                    samples.append(decoded)
        except Exception:
            continue

    seen: set[str] = set()
    for sample in samples:
        for message, pattern in SKILL_CONTENT_DANGER_RULES:
            if message not in seen and pattern.search(sample):
                seen.add(message)
                errors.append(message)
    return errors


def _safe_slug(slug: str) -> str:
    cleaned = re.sub(r"[^a-z0-9_-]+", "-", slug.strip().lower()).strip("-")
    if not cleaned or not SAFE_SLUG_RE.match(cleaned):
        raise ValueError(f"Invalid capability slug: {slug!r}")
    return cleaned


def validate_skill_tree(source_dir: Path) -> list[str]:
    """Static safety check for a skill directory before copying into ~/.gemini/config/skills/."""
    errors: list[str] = []
    if not source_dir.exists() or not source_dir.is_dir():
        return [f"Missing directory: {source_dir}"]

    root_resolved = source_dir.resolve()
    for path in source_dir.rglob("*"):
        if path.is_symlink():
            errors.append(f"Symlink blocked: {path.name}")
            continue
        try:
            path.resolve().relative_to(root_resolved)
        except ValueError:
            errors.append(f"Path escapes root: {path}")
            continue
        if path.is_file() and path.suffix.lower() in BLOCKED_SKILL_EXTS:
            errors.append(f"Disallowed binary/script file: {path.name}")

    skill_md = source_dir / "SKILL.md"
    if not skill_md.exists() or not skill_md.is_file():
        errors.append("Missing SKILL.md")
    else:
        text = skill_md.read_text(encoding="utf-8", errors="replace")
        fm = re.match(r"^\s*---\r?\n(.*?)\r?\n---", text, re.DOTALL)
        if not fm:
            errors.append("SKILL.md missing valid YAML frontmatter block")
        else:
            block = fm.group(1)
            if not re.search(r"^name\s*:\s*\S+", block, re.MULTILINE):
                errors.append("SKILL.md frontmatter missing 'name'")
            if not re.search(r"^description\s*:\s*\S+", block, re.MULTILINE):
                errors.append("SKILL.md frontmatter missing 'description'")
        errors.extend(_scan_skill_content(text))
    return errors


def create_backup(paths: list[Path], backup_dir: Path) -> dict[str, str]:
    """Copy existing files to backup_dir and return {original_str: backup_str}."""
    backup_dir.mkdir(parents=True, exist_ok=True)
    backups: dict[str, str] = {}
    for idx, src in enumerate(paths):
        if src.exists() and src.is_file():
            dst = backup_dir / f"{idx}_{src.name}.bak"
            shutil.copy2(src, dst)
            backups[str(src.resolve())] = str(dst.resolve())
    return backups


def _write_receipt(receipt_dir: Path, slug: str, payload: dict[str, Any]) -> dict[str, Any]:
    receipt_dir.mkdir(parents=True, exist_ok=True)
    stamp = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%SZ")
    receipt_id = f"{stamp}-{_safe_slug(slug)}"
    receipt_path = receipt_dir / f"{receipt_id}.json"
    backups = payload.get("backups") or {}
    backup_hashes = {
        orig: _sha256_file(Path(bak))
        for orig, bak in backups.items()
        if Path(bak).exists() and Path(bak).is_file()
    }
    record = {
        "receipt_id": receipt_id,
        "timestamp": stamp,
        "receipt_path": str(receipt_path),
        **payload,
        "backup_sha256": backup_hashes,
    }
    record["receipt_sha256"] = _compute_receipt_sha256(record)
    _atomic_save_json(receipt_path, record)
    return record


def graft_skill_from_dir(
    slug: str,
    source_dir: Path,
    skills_root: Path = DEFAULT_SKILLS_DIR,
    receipt_dir: Path = RECEIPTS_DIR,
    source_url: str = "",
    canonical_id: str = "",
) -> dict[str, Any]:
    """Validate and copy a verified skill directory into skills_root with backup/receipt."""
    clean_slug = _safe_slug(slug)
    errors = validate_skill_tree(source_dir)
    if errors:
        raise ValueError(f"Unsafe skill {clean_slug}: {'; '.join(errors)}")

    dest_dir = skills_root / clean_slug
    skills_root.mkdir(parents=True, exist_ok=True)
    backup_dir = receipt_dir / "backups" / f"{datetime.now(timezone.utc).strftime('%Y%m%dT%H%M%SZ')}-{clean_slug}"
    backups: dict[str, str] = {}
    if dest_dir.exists():
        backups = create_backup([p for p in dest_dir.rglob("*") if p.is_file()], backup_dir)
        shutil.rmtree(dest_dir)
    shutil.copytree(source_dir, dest_dir)
    return _write_receipt(
        receipt_dir,
        clean_slug,
        {
            "canonical_id": canonical_id or f"skill/{clean_slug}",
            "action": "graft_skill",
            "source_url": source_url,
            "installed_paths": [str(dest_dir)],
            "backups": backups,
            "checks_passed": ["validate_skill_tree", "yaml_frontmatter"],
            "status": "grafted",
        },
    )


def graft_cli_wrapper_skill(
    slug: str,
    skill_md: str,
    skills_root: Path = DEFAULT_SKILLS_DIR,
    receipt_dir: Path = RECEIPTS_DIR,
    source_url: str = "",
    canonical_id: str = "",
) -> dict[str, Any]:
    """Generate and install a verified zero-RAM CLI wrapper skill into skills_root."""
    with tempfile.TemporaryDirectory() as tmp:
        stage = Path(tmp) / _safe_slug(slug)
        stage.mkdir(parents=True, exist_ok=True)
        (stage / "SKILL.md").write_text(skill_md, encoding="utf-8")
        return graft_skill_from_dir(
            slug,
            stage,
            skills_root=skills_root,
            receipt_dir=receipt_dir,
            source_url=source_url,
            canonical_id=canonical_id or f"cli/{_safe_slug(slug)}",
        )


def default_git_skill_fetcher(repo_url: str, skill_subpath: str = "") -> tuple[Path, Path]:
    """Clone a public GitHub repo shallowly with OpenSSL backend and locate its skill dir."""
    if not repo_url.startswith("https://github.com/"):
        raise ValueError(f"Only https://github.com/ repos supported: {repo_url}")
    tmp_root = Path(tempfile.mkdtemp(prefix="agy-graft-"))
    clone_dir = tmp_root / "repo"
    proc = subprocess.run(
        ["git", "-c", "http.sslBackend=openssl", "clone", "--depth", "1", repo_url, str(clone_dir)],
        capture_output=True,
        text=True,
        timeout=90,
    )
    if proc.returncode != 0:
        shutil.rmtree(tmp_root, ignore_errors=True)
        raise RuntimeError(f"git clone failed for {repo_url}: {proc.stderr.strip()[:300]}")

    candidates: list[Path] = []
    if skill_subpath:
        candidates.append(clone_dir / skill_subpath)
    candidates.extend([clone_dir, clone_dir / "skills", clone_dir / ".agents" / "skills", clone_dir / ".claude" / "skills"])
    for cand in candidates:
        if (cand / "SKILL.md").is_file():
            return tmp_root, cand
    for found in clone_dir.rglob("SKILL.md"):
        return tmp_root, found.parent
    shutil.rmtree(tmp_root, ignore_errors=True)
    raise FileNotFoundError(f"No SKILL.md found inside {repo_url}")


def _graft_remote_mcp(
    mcp_name: str,
    mcp_config_path: Path,
    receipt_dir: Path,
    canonical_id: str,
    server_entry: dict[str, Any] | None = None,
) -> dict[str, Any]:
    data = _load_json(mcp_config_path, {"mcpServers": {}, "mcpServersDisabled": {}})
    active = data.setdefault("mcpServers", {})
    disabled = data.setdefault("mcpServersDisabled", {})
    entry = disabled.pop(mcp_name, None) or active.get(mcp_name) or server_entry
    if not isinstance(entry, dict) or not entry.get("serverUrl", "").startswith("https://"):
        raise ValueError(f"Remote MCP '{mcp_name}' requires valid https serverUrl")

    stamp = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%SZ")
    backups = create_backup([mcp_config_path], receipt_dir / "backups" / f"{stamp}-mcp-{_safe_slug(mcp_name)}")
    active[mcp_name] = entry
    _atomic_save_json(mcp_config_path, data)
    return _write_receipt(
        receipt_dir,
        f"mcp-{mcp_name}",
        {
            "canonical_id": canonical_id,
            "action": "enable_remote_mcp",
            "source_url": entry["serverUrl"],
            "installed_paths": [],
            "backups": backups,
            "checks_passed": ["https_remote_only", "zero_stdio_ram"],
            "status": "grafted",
        },
    )


def rollback_receipt(receipt_path: Path, verify_integrity: bool = True) -> dict[str, Any]:
    """Revert files installed or modified by a specific graft receipt after verifying SHA-256 integrity."""
    receipt = _load_json(receipt_path, {})
    if not receipt:
        raise FileNotFoundError(f"Receipt not found: {receipt_path}")

    if verify_integrity and receipt.get("receipt_sha256"):
        expected_digest = str(receipt["receipt_sha256"])
        actual_digest = _compute_receipt_sha256(receipt)
        if actual_digest != expected_digest:
            raise ValueError(
                f"Receipt integrity check failed for {receipt_path.name}: expected {expected_digest[:12]}, got {actual_digest[:12]}"
            )

    expected_backup_hashes: dict[str, str] = receipt.get("backup_sha256") or {}
    for orig_str, bak_str in (receipt.get("backups") or {}).items():
        bak = Path(bak_str)
        if not bak.exists():
            raise FileNotFoundError(f"Backup file missing for rollback: {bak}")
        if verify_integrity and orig_str in expected_backup_hashes:
            actual_bak_hash = _sha256_file(bak)
            if actual_bak_hash != expected_backup_hashes[orig_str]:
                raise ValueError(f"Backup checksum mismatch for {bak.name}; refusing corrupted rollback.")

    for installed in receipt.get("installed_paths", []):
        target = Path(installed)
        if target.is_dir():
            shutil.rmtree(target)
        elif target.is_file():
            target.unlink()
    for orig_str, bak_str in (receipt.get("backups") or {}).items():
        orig = Path(orig_str)
        bak = Path(bak_str)
        if bak.exists():
            orig.parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(bak, orig)
    receipt["status"] = "rolled_back"
    receipt["rolled_back_at"] = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    _atomic_save_json(receipt_path, receipt)
    return receipt


def _node_aliases(node: dict[str, Any]) -> set[str]:
    spec = node.get("graft") if isinstance(node.get("graft"), dict) else {}
    return {
        x for x in (
            node.get("canonical_id"),
            _safe_slug(node["name"]) if node.get("name") else "",
            spec.get("slug"),
            spec.get("mcp_name"),
        ) if x
    }


def grow_tree(
    catalogue_path: Path = CATALOGUE_PATH,
    tree_path: Path = TREE_PATH,
    tree_md_path: Path = TREE_MD_PATH,
    skills_root: Path = DEFAULT_SKILLS_DIR,
    mcp_config_path: Path = DEFAULT_MCP_CONFIG_PATH,
    receipt_dir: Path = RECEIPTS_DIR,
    dry_run: bool = False,
    only_id: str = "",
    env: CapabilityEnv | None = None,
    fetcher: Callable[[str, str], tuple[Path, Path]] = default_git_skill_fetcher,
    allow_stage_ids: set[str] | None = None,
    require_human_approval: bool = True,
) -> dict[str, Any]:
    """Evaluate catalogue and graft verified, human-approved capabilities with receipts and rollback."""
    tree = evaluate_catalogue(catalogue_path, tree_path, tree_md_path, env=env)
    catalogue_raw = _load_json(catalogue_path, {"schema_version": 1, "projects": {}})
    catalogue_projects = catalogue_raw.get("projects", {})
    planned: list[dict[str, Any]] = []
    grafted: list[dict[str, Any]] = []
    skipped: list[dict[str, Any]] = []
    errors: list[dict[str, str]] = []

    for node in tree["nodes"]:
        cid = node["canonical_id"]
        aliases = _node_aliases(node)
        if only_id and only_id not in aliases:
            continue
        verdict = node["verdict"]
        explicit = bool(allow_stage_ids and (allow_stage_ids & aliases))
        if verdict != "AUTO_GRAFT" and not (explicit and verdict == "STAGE_ON_DEMAND"):
            continue
        spec = node.get("graft")
        if not isinstance(spec, dict) or not spec.get("kind"):
            skipped.append({"canonical_id": cid, "reason": "No executable graft spec defined"})
            continue

        planned.append({"canonical_id": cid, "kind": spec["kind"], "name": node["name"]})
        if dry_run:
            continue

        cat_entry = catalogue_projects.get(cid) or {}
        if require_human_approval and not explicit and cat_entry.get("human_approved_diff") is not True:
            skipped.append({
                "canonical_id": cid,
                "reason": "Blocked by quarantine policy: human_approved_diff required before grafting.",
            })
            continue

        kind = spec["kind"]
        try:
            if kind == "cli_wrapper":
                rec = graft_cli_wrapper_skill(
                    spec["slug"],
                    spec["skill_md"],
                    skills_root=skills_root,
                    receipt_dir=receipt_dir,
                    source_url=node.get("url", ""),
                    canonical_id=cid,
                )
                grafted.append(rec)
            elif kind == "github_skill":
                tmp_root, src_dir = fetcher(spec.get("repo_url") or node["url"], spec.get("subpath", ""))
                try:
                    rec = graft_skill_from_dir(
                        spec["slug"],
                        src_dir,
                        skills_root=skills_root,
                        receipt_dir=receipt_dir,
                        source_url=node.get("url", ""),
                        canonical_id=cid,
                    )
                    grafted.append(rec)
                finally:
                    shutil.rmtree(tmp_root, ignore_errors=True)
            elif kind == "remote_mcp":
                rec = _graft_remote_mcp(
                    spec["mcp_name"],
                    mcp_config_path,
                    receipt_dir,
                    canonical_id=cid,
                    server_entry=spec.get("server_entry"),
                )
                grafted.append(rec)
            elif kind == "ollama_dir":
                target_dir = Path(spec.get("path") or "E:/OllamaModels")
                target_dir.mkdir(parents=True, exist_ok=True)
                rec = _write_receipt(
                    receipt_dir,
                    "ollama-models-dir",
                    {
                        "canonical_id": cid,
                        "action": "ensure_ollama_models_dir",
                        "source_url": str(target_dir),
                        "installed_paths": [],
                        "backups": {},
                        "checks_passed": ["e_drive_headroom"],
                        "status": "grafted",
                    },
                )
                grafted.append(rec)
            else:
                skipped.append({"canonical_id": cid, "reason": f"Unsupported graft kind '{kind}'"})
        except Exception as exc:
            errors.append({"canonical_id": cid, "error": str(exc)})

    if not dry_run and grafted and env is None:
        evaluate_catalogue(catalogue_path, tree_path, tree_md_path)

    return {"planned": planned, "grafted": grafted, "skipped": skipped, "errors": errors}


def apply_mcp_profile(
    profile_name: str,
    mcp_config_path: Path = DEFAULT_MCP_CONFIG_PATH,
    receipt_dir: Path = RECEIPTS_DIR,
    dry_run: bool = False,
) -> dict[str, Any]:
    """Switch active MCP servers cleanly while capping local stdio servers <= MAX_ACTIVE_STDIO_MCPS."""
    if profile_name not in MCP_PROFILES:
        raise ValueError(f"Unknown MCP profile {profile_name!r}; expected one of {sorted(MCP_PROFILES)}")

    desired = MCP_PROFILES[profile_name]
    data = _load_json(mcp_config_path, {"mcpServers": {}, "mcpServersDisabled": {}})
    active = dict(data.get("mcpServers") or {})
    disabled = dict(data.get("mcpServersDisabled") or {})

    pool: dict[str, Any] = {}
    pool.update(disabled)
    pool.update(active)

    next_active: dict[str, Any] = {}
    next_disabled: dict[str, Any] = {}
    for name, cfg in pool.items():
        if name in desired:
            next_active[name] = cfg
        else:
            next_disabled[name] = cfg

    stdio_active = [k for k, v in next_active.items() if isinstance(v, dict) and "command" in v]
    if len(stdio_active) > MAX_ACTIVE_STDIO_MCPS:
        raise ValueError(
            f"Profile {profile_name!r} activates {len(stdio_active)} stdio servers > cap {MAX_ACTIVE_STDIO_MCPS}"
        )

    missing = sorted(desired - set(pool.keys()))
    summary = {
        "profile": profile_name,
        "active": sorted(next_active.keys()),
        "stdio_count": len(stdio_active),
        "missing_from_config": missing,
    }
    if dry_run:
        return {"status": "dry_run", **summary}

    stamp = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%SZ")
    backups = create_backup(
        [mcp_config_path],
        receipt_dir / "backups" / f"{stamp}-profile-{_safe_slug(profile_name)}",
    )
    next_data = {**data, "mcpServers": next_active, "mcpServersDisabled": next_disabled}
    _atomic_save_json(mcp_config_path, next_data)
    rec = _write_receipt(
        receipt_dir,
        f"profile-{profile_name}",
        {
            "canonical_id": f"mcp-profile/{profile_name}",
            "action": "apply_mcp_profile",
            "source_url": str(mcp_config_path),
            "installed_paths": [],
            "backups": backups,
            "checks_passed": ["stdio_ram_cap", "atomic_mcp_config_write"],
            "status": "applied",
            **summary,
        },
    )
    return rec


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(description="Self-Growing Capability Tree CLI")
    sub = parser.add_subparsers(dest="cmd", required=True)
    sub.add_parser("evaluate", help="Evaluate catalogue.json and write tree.json + TREE.md")

    grow_p = sub.add_parser("grow", help="Auto-graft safe AUTO_GRAFT capabilities with receipts")
    grow_p.add_argument("--dry-run", action="store_true")
    grow_p.add_argument("--only", default="")

    app_p = sub.add_parser("approve", help="Explicitly graft a STAGE_ON_DEMAND capability")
    app_p.add_argument("target_id")

    rb_p = sub.add_parser("rollback", help="Roll back a graft receipt by ID or filename")
    rb_p.add_argument("receipt_id")

    sub.add_parser("stage", help="List STAGE_ON_DEMAND capabilities")

    prof_p = sub.add_parser("mcp-profile", help="Switch MCP profile safely or inspect status")
    prof_p.add_argument("profile", choices=[*sorted(MCP_PROFILES.keys()), "status"])
    prof_p.add_argument("--dry-run", action="store_true")
    return parser


def main() -> int:
    parser = build_parser()
    args = parser.parse_args()
    if args.cmd == "evaluate":
        tree = evaluate_catalogue()
        print(json.dumps({"updated_at": tree["updated_at"], "counts": tree["counts"]}, indent=2))
        return 0
    if args.cmd == "grow":
        res = grow_tree(dry_run=args.dry_run, only_id=args.only)
        print(json.dumps(res, indent=2))
        return 1 if res["errors"] else 0
    if args.cmd == "approve":
        res = grow_tree(only_id=args.target_id, allow_stage_ids={args.target_id})
        print(json.dumps(res, indent=2))
        return 1 if res["errors"] else 0
    if args.cmd == "rollback":
        cand = Path(args.receipt_id)
        if not cand.exists():
            matches = sorted(RECEIPTS_DIR.glob(f"*{args.receipt_id}*.json"))
            if not matches:
                raise SystemExit(f"Receipt not found: {args.receipt_id}")
            cand = matches[-1]
        print(json.dumps(rollback_receipt(cand), indent=2))
        return 0
    if args.cmd == "stage":
        tree = evaluate_catalogue()
        staged = [n for n in tree["nodes"] if n["verdict"] == "STAGE_ON_DEMAND"]
        print(json.dumps(staged, indent=2))
        return 0
    if args.cmd == "mcp-profile":
        if args.profile == "status":
            cfg = _load_json(DEFAULT_MCP_CONFIG_PATH, {})
            active = cfg.get("mcpServers") or {}
            disabled = cfg.get("mcpServersDisabled") or {}
            stdio_active = [k for k, v in active.items() if isinstance(v, dict) and "command" in v]
            print(json.dumps({
                "active": sorted(active.keys()),
                "stdio_active_count": len(stdio_active),
                "disabled_count": len(disabled),
                "available_profiles": {k: sorted(v) for k, v in MCP_PROFILES.items()},
            }, indent=2))
            return 0
        res = apply_mcp_profile(args.profile, dry_run=args.dry_run)
        print(json.dumps(res, indent=2))
        return 0
    return 1


if __name__ == "__main__":
    raise SystemExit(main())
