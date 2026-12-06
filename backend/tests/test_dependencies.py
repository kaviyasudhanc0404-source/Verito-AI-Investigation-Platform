"""
tests/test_dependencies.py
--------------------------
pyproject.toml (read by FastAPI Cloud) and requirements.txt (pip, CI) list the same
dependencies, each pinned to one exact version, so every install is the tested one.
"""

import tomllib
from pathlib import Path

BACKEND = Path(__file__).resolve().parents[1]


def pyproject_deps() -> list[str]:
    return tomllib.loads((BACKEND / "pyproject.toml").read_text(encoding="utf-8"))["project"]["dependencies"]


def requirements_deps() -> list[str]:
    lines = (BACKEND / "requirements.txt").read_text(encoding="utf-8").splitlines()
    return [line.split("#")[0].strip() for line in lines if line.split("#")[0].strip()]


def test_both_files_list_the_same_dependencies():
    assert sorted(pyproject_deps()) == sorted(requirements_deps())


def test_every_dependency_is_pinned_exactly():
    loose = [dep for dep in pyproject_deps() if "==" not in dep or any(op in dep for op in (">", "<", "~", ","))]
    assert loose == [], f"pin these to one version (==): {loose}"
