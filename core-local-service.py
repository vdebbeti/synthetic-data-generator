#!/usr/bin/env python
"""Localhost bridge for ARS-CORE Phase 4 validation.

The hosted Next.js app should never receive clinical datasets. This small
service runs on the user's workstation, accepts files from the browser over
127.0.0.1, invokes the local CDISC CORE Python engine, returns JSON, and
removes temporary uploaded files after each request.
"""

from __future__ import annotations

import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import uuid
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Dict, List, Tuple


HOST = os.environ.get("ARS_CORE_LOCAL_HOST", "127.0.0.1")
PORT = int(os.environ.get("ARS_CORE_LOCAL_PORT", "8787"))


def _discover_engine_dir() -> Path:
    configured = os.environ.get("CORE_ENGINE_DIR")
    if configured:
        return Path(configured).resolve()

    candidates = [
        Path.cwd() / "cdisc-rules-engine-main",
        Path.cwd() / "sources" / "cdisc-rules-engine-main",
        Path.cwd().parent / "cdisc-rules-engine-main",
    ]
    for candidate in candidates:
        if (candidate / "core.py").exists():
            return candidate.resolve()
    return candidates[0].resolve()


ENGINE_DIR = _discover_engine_dir()


def _discover_engine_python() -> Path:
    configured = os.environ.get("CORE_PYTHON")
    if configured:
        return Path(configured).resolve()

    candidates = [
        ENGINE_DIR / ".venv" / "Scripts" / "python.exe",
        ENGINE_DIR / ".venv" / "bin" / "python",
    ]
    for candidate in candidates:
        if candidate.exists():
            return candidate.resolve()
    return Path(sys.executable).resolve()


ENGINE_PYTHON = _discover_engine_python()


def _process_failure_detail(result: subprocess.CompletedProcess[str]) -> str:
    for output in (result.stderr, result.stdout):
        lines = [line.strip() for line in output.splitlines() if line.strip()]
        if lines:
            return lines[-1]
    return f"CORE exited with code {result.returncode} without diagnostic output."


def _core_startup_error(result: subprocess.CompletedProcess[str]) -> str:
    detail = _process_failure_detail(result)
    if "ModuleNotFoundError" in detail or "ImportError" in detail:
        return (
            f"CORE could not start: {detail}. Configure CORE with Python 3.12 "
            "and install its requirements in that environment."
        )
    return f"CORE could not start: {detail}"


def _check_engine() -> Tuple[bool, str]:
    core_py = ENGINE_DIR / "core.py"
    if not core_py.exists():
        return False, f"core.py not found in {ENGINE_DIR}"
    try:
        result = subprocess.run(
            [str(ENGINE_PYTHON), "core.py", "--help"],
            cwd=str(ENGINE_DIR),
            capture_output=True,
            text=True,
            timeout=30,
            check=False,
        )
    except (OSError, subprocess.TimeoutExpired) as exc:
        return False, f"Unable to start CORE with {ENGINE_PYTHON}: {exc}"
    if result.returncode != 0:
        return False, _core_startup_error(result)
    return True, "Local CORE bridge can reach the engine. Ensure its rule cache has been populated with core.py update-cache before validating."


def _safe_filename(name: str) -> str:
    name = Path(name.replace("\\", "/")).name
    name = re.sub(r"[^A-Za-z0-9._-]+", "_", name).strip("._")
    return name or f"upload-{uuid.uuid4().hex}"


def _json_response(handler: BaseHTTPRequestHandler, status: int, payload: dict) -> None:
    body = json.dumps(payload, default=str).encode("utf-8")
    handler.send_response(status)
    handler.send_header("Content-Type", "application/json")
    handler.send_header("Content-Length", str(len(body)))
    handler.send_header("Access-Control-Allow-Origin", "*")
    handler.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
    handler.send_header("Access-Control-Allow-Headers", "Content-Type")
    handler.end_headers()
    handler.wfile.write(body)


def _parse_content_disposition(value: str) -> Tuple[str, str]:
    name = ""
    filename = ""
    for part in value.split(";"):
      part = part.strip()
      if part.startswith("name="):
          name = part.split("=", 1)[1].strip('"')
      elif part.startswith("filename="):
          filename = part.split("=", 1)[1].strip('"')
    return name, filename


def _parse_multipart(body: bytes, content_type: str) -> Tuple[Dict[str, str], Dict[str, List[Tuple[str, bytes]]]]:
    match = re.search(r"boundary=(?P<boundary>[^;]+)", content_type)
    if not match:
        raise ValueError("Missing multipart boundary.")
    boundary = match.group("boundary").strip('"').encode("utf-8")
    fields: Dict[str, str] = {}
    files: Dict[str, List[Tuple[str, bytes]]] = {}

    for raw_part in body.split(b"--" + boundary)[1:]:
        if raw_part.startswith(b"--"):
            break
        part = raw_part[2:] if raw_part.startswith(b"\r\n") else raw_part
        if not part:
            continue
        header_blob, separator, content = part.partition(b"\r\n\r\n")
        if not header_blob or not separator:
            continue
        headers = {}
        for line in header_blob.decode("utf-8", "replace").split("\r\n"):
            key, _, value = line.partition(":")
            headers[key.lower()] = value.strip()
        disposition = headers.get("content-disposition", "")
        field_name, filename = _parse_content_disposition(disposition)
        if not field_name:
            continue
        if content.endswith(b"\r\n"):
            content = content[:-2]
        if filename:
            files.setdefault(field_name, []).append((filename, content))
        else:
            fields[field_name] = content.decode("utf-8", "replace")
    return fields, files


def _split_rule_ids(value: str) -> List[str]:
    return [item.strip() for item in re.split(r"[,\s]+", value or "") if item.strip()]


def _build_core_command(fields: Dict[str, str], data_dir: Path, output_stem: Path, define_path: Path | None) -> List[str]:
    command = [
        str(ENGINE_PYTHON),
        "core.py",
        "validate",
        "-s",
        fields.get("standard", "sdtmig"),
        "-v",
        fields.get("version", "3-4"),
        "-d",
        str(data_dir),
        "-of",
        "JSON",
        "-rr",
        "-o",
        str(output_stem),
        "-p",
        "disabled",
        "-l",
        "disabled",
    ]

    substandard = fields.get("substandard", "").strip()
    if fields.get("standard", "").lower() == "tig" and substandard:
        command.extend(["-ss", substandard])

    if define_path:
        command.extend(["-dxp", str(define_path)])

    for rule_id in _split_rule_ids(fields.get("rules", "")):
        command.extend(["-r", rule_id])
    for rule_id in _split_rule_ids(fields.get("excludeRules", "")):
        command.extend(["-er", rule_id])

    return command


class CoreBridgeHandler(BaseHTTPRequestHandler):
    server_version = "ARSCoreLocalBridge/0.1"

    def do_OPTIONS(self) -> None:  # noqa: N802
        _json_response(self, 204, {})

    def do_GET(self) -> None:  # noqa: N802
        if self.path.rstrip("/") != "/health":
            _json_response(self, 404, {"ok": False, "message": "Unknown endpoint."})
            return
        ok, message = _check_engine()
        _json_response(
            self,
            200 if ok else 500,
            {
                "ok": ok,
                "message": message,
                "engine": str(ENGINE_DIR),
                "python": sys.executable,
                "pythonVersion": sys.version.split()[0],
                "enginePython": str(ENGINE_PYTHON),
            },
        )

    def do_POST(self) -> None:  # noqa: N802
        if self.path.rstrip("/") != "/validate":
            _json_response(self, 404, {"ok": False, "message": "Unknown endpoint."})
            return

        if not (ENGINE_DIR / "core.py").exists():
            _json_response(self, 500, {"ok": False, "error": f"core.py not found in {ENGINE_DIR}"})
            return

        content_length = int(self.headers.get("Content-Length", "0"))
        content_type = self.headers.get("Content-Type", "")
        try:
            fields, uploaded = _parse_multipart(self.rfile.read(content_length), content_type)
        except Exception as exc:  # noqa: BLE001
            _json_response(self, 400, {"ok": False, "error": f"Invalid multipart request: {exc}"})
            return

        with tempfile.TemporaryDirectory(prefix="ars-core-local-") as tmp:
            tmp_path = Path(tmp)
            data_dir = tmp_path / "datasets"
            data_dir.mkdir(parents=True, exist_ok=True)
            define_path = None
            saved_files: List[str] = []

            if len(uploaded.get("defineXml", [])) > 1:
                _json_response(self, 400, {"ok": False, "error": "Provide only one Define-XML file per validation run."})
                return

            for field_name in ("datasets", "defineXml"):
                for filename, content in uploaded.get(field_name, []):
                    safe_name = _safe_filename(filename)
                    if field_name == "defineXml" and Path(safe_name).suffix.lower() != ".xml":
                        _json_response(self, 400, {"ok": False, "error": "The Define-XML attachment must be an .xml file."})
                        return
                    target_dir = tmp_path if field_name == "defineXml" else data_dir
                    target = target_dir / safe_name
                    target.write_bytes(content)
                    saved_files.append(safe_name)
                    if field_name == "defineXml":
                        define_path = target

            if not any(data_dir.iterdir()):
                _json_response(self, 400, {"ok": False, "error": "No dataset files were provided."})
                return

            output_stem = tmp_path / "core-output"
            command = _build_core_command(fields, data_dir, output_stem, define_path)
            try:
                result = subprocess.run(
                    command,
                    cwd=str(ENGINE_DIR),
                    capture_output=True,
                    text=True,
                    timeout=int(os.environ.get("ARS_CORE_LOCAL_TIMEOUT", "900")),
                    check=False,
                )
            except subprocess.TimeoutExpired:
                _json_response(self, 504, {"ok": False, "error": "CORE validation timed out."})
                return
            except OSError as exc:
                _json_response(self, 500, {"ok": False, "error": f"Unable to start CORE: {exc}"})
                return

            report_path = output_stem.with_suffix(".json")
            report = None
            report_error = ""
            if report_path.exists():
                try:
                    with report_path.open("r", encoding="utf-8") as handle:
                        report = json.load(handle)
                except (OSError, json.JSONDecodeError) as exc:
                    report_error = f"CORE wrote an unreadable JSON report: {exc}"

            status = 200 if result.returncode == 0 and report is not None else 500
            error = ""
            if result.returncode != 0:
                error = f"CORE validation failed: {_process_failure_detail(result)}"
            elif report is None:
                error = report_error or f"CORE completed without writing the expected JSON report at {report_path}."
            _json_response(
                self,
                status,
                {
                    "ok": status == 200,
                    "error": error or None,
                    "returnCode": result.returncode,
                    "stdout": result.stdout[-8000:],
                    "stderr": result.stderr[-8000:],
                    "savedFiles": saved_files,
                    "report": report,
                    "message": "CORE validation complete." if status == 200 else error,
                },
            )

    def log_message(self, fmt: str, *args: object) -> None:
        sys.stderr.write("%s - %s\n" % (self.address_string(), fmt % args))


def main() -> int:
    if not shutil.which(sys.executable):
        print("Python executable was not found.", file=sys.stderr)
        return 1
    print(f"ARS-CORE local bridge listening on http://{HOST}:{PORT}")
    print(f"CORE engine directory: {ENGINE_DIR}")
    ThreadingHTTPServer((HOST, PORT), CoreBridgeHandler).serve_forever()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
