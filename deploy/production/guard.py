"""Offline compliance checks, including negative controls against the actual Guard engine."""
import json
from pathlib import Path
import subprocess
import guardpycfn

directory = Path(__file__).parent
rules = (directory / "production.guard").read_text(encoding="utf8")

def check(document, expected):
    response = guardpycfn.validate_with_guard(json.dumps(document), rules)
    if not response["success"] or response["result"]["status"] != expected:
        raise RuntimeError(str(response)[:1500])

for phase in ("foundation", "health"):
    template = json.loads(subprocess.check_output(["node", str(directory / "stack.mjs"), phase]))
    check(template, "PASS")
    resources = template["Resources"]
    for key, path, invalid in [
        ("Postgres", ["PubliclyAccessible"], True),
        ("Postgres", ["StorageEncrypted"], False),
        ("Tasks0", ["MapPublicIpOnLaunch"], True),
        ("VerifiedTLS", ["MutualAuthentication","Mode"], "passthrough"),
        ("HealthService", ["EnableExecuteCommand"], True),
    ]:
        if key in resources:
            obj = resources[key]["Properties"]
            for part in path[:-1]:
                obj = obj[part]
            old = obj[path[-1]]
            obj[path[-1]] = invalid
            check(template, "FAIL")
            obj[path[-1]] = old
    print(phase, "Guard checks and negative controls passed")
