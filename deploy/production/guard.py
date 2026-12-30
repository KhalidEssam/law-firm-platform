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

for profile in ("original", "private", "balanced", "lean", "budget"):
    for phase in ("foundation", "health"):
        template = json.loads(subprocess.check_output(
            ["node", str(directory / "stack.mjs"), phase, profile]))
        check(template, "PASS")
        resources = template["Resources"]
        count = 0
        for kind in ("SecurityGroupIngress", "SecurityGroupEgress", "Route"):
            resources["Unexpected"] = {"Type": "AWS::EC2::" + kind, "Properties": {"IpProtocol": "tcp"}}
            check(template, "FAIL")
            count += 1
            del resources["Unexpected"]
        egress = resources["TaskSG"]["Properties"]["SecurityGroupEgress"]
        egress.append(egress[0])
        check(template, "FAIL")
        count += 1
        egress.pop()
        for key, path, invalid in [
            ("Postgres", ["PubliclyAccessible"], True),
            ("Postgres", ["StorageEncrypted"], False),
            ("Postgres", ["MultiAZ"], profile == "budget"),
            ("Tasks0", ["MapPublicIpOnLaunch"], True),
            ("Data0Routes", ["RouteTableId", "Ref"], "PublicRoutes"),
            ("TaskSG", ["SecurityGroupEgress", 1, "ToPort"], 8443),
            ("TaskSG", ["SecurityGroupEgress", 0, "FromPort"], 1),
            ("ToPostgres", ["IpProtocol"], "-1"),
            ("ToPostgres", ["SourceSecurityGroupId","Ref"], "EdgeSG"),
            ("TaskInternet", ["RouteTableId","Ref"], "DatabaseRoutes"),
            ("ToTask", ["SourceSecurityGroupId","Ref"], "DatabaseSG"),
            ("VerifiedTLS", ["MutualAuthentication","Mode"], "passthrough"),
            ("HealthService", ["EnableExecuteCommand"], True),
            ("HealthService", ["NetworkConfiguration","AwsvpcConfiguration","AssignPublicIp"],
             "ENABLED" if profile in ("original","private") else "DISABLED"),
            ("Definition", ["RuntimePlatform","CpuArchitecture"],
             "ARM64" if profile == "original" else "X86_64"),
        ]:
            if key in resources:
                obj = resources[key]["Properties"]
                for part in path[:-1]:
                    obj = obj[part]
                old = obj[path[-1]]
                obj[path[-1]] = invalid
                check(template, "FAIL")
                count += 1
                obj[path[-1]] = old
        print(profile, phase, "Guard checks and",count,"negative controls passed")
