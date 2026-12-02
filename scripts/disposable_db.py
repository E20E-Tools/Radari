"""Same rule as scripts/disposable-db.ts and e2e/security/fixtures.py: the throwaway database's
socket folder is a radar-db-* folder directly inside /tmp or, on Windows (no /tmp), directly
inside the system temp folder, and PGHOST points at it. Never a host name."""
import os
import re
import tempfile


def is_disposable(marker: str) -> bool:
    # A ".." part could lead out of the temp folder (e.g. /tmp/radar-db-x/../..), so none is allowed.
    if ".." in marker.replace("\\", "/").split("/"):
        return False
    if re.fullmatch(r"/tmp/radar-db-[^/\\]+", marker):
        return True
    if not os.path.isabs(marker) or not os.path.basename(marker).startswith("radar-db-"):
        return False
    parent = os.path.normcase(os.path.abspath(os.path.dirname(marker)))
    return parent == os.path.normcase(os.path.abspath(tempfile.gettempdir()))


def running_on_disposable_db() -> bool:
    db = os.environ.get("RADAR_DISPOSABLE_DB", "")
    return bool(db) and os.environ.get("PGHOST") == db and is_disposable(db)
