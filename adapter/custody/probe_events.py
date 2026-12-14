#!/usr/bin/env python3
"""Actual pinned-Paper counterexample to event-only custody, NOT a grant test."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import socket
import subprocess
import tempfile
import time

ROOT = Path(__file__).resolve().parents[2]
SERVER_SHA = "c64fb7dbc95cd15aa0b7460a5b1e117eef5ee91c4e6fa7a8f1fe6487b6c31507"
OPERATIONS = {
    "fixture-replace-left", "fixture-replace-right", "equipment-identical",
    "pdc-identical", "pdc-remove", "pdc-copyTo",
}


def verify_item_name(lines):
    """Exact cold-name TEST census; no rendering or production qualification."""
    fields = {
        0: ("contents", "siblings", "style", "visualOrderText", "decomposedWith"),
        1: ("key", "fallback", "args", "decomposedWith", "decomposedParts"),
        3: ("elementData", "size", "modCount"),
        5: ("color", "shadowColor", "bold", "italic", "underlined", "strikethrough",
            "obfuscated", "clickEvent", "hoverEvent", "insertion", "font"),
        6: ("array",),
    }
    expected = {f"{node}-{field}-{mode}": "LOST oldValid=false"
                for node, names in fields.items() for field in names
                for mode in ("external", "helper")}
    expected.update({case: "HELD oldValid=true" for case in
                     ("cold-readers-held", "original-name-closure-retained")})
    observations = [line for line in lines if line.startswith("native-item-name=")]
    actual = {}
    for line in observations:
        case, separator, state = line.removeprefix("native-item-name=").partition(" state=")
        if not separator or case in actual:
            raise AssertionError("malformed/duplicate cold item-name proof: " + case)
        actual[case] = state
    if actual.keys() != expected.keys():
        raise AssertionError("incomplete/unexpected cold item-name census")
    for case, state in expected.items():
        if not actual[case].startswith(state + " "):
            raise AssertionError("wrong cold item-name custody: " + case)


def ordinary_result(owned_state, seconds):
    """Diagnosis only: a projected graph is still NOT qualified or a grant."""
    log = owned_state / "paper.log"
    deadline = time.monotonic() + seconds
    while True:
        text = log.read_text(errors="replace")
        if "CUSTODY_EVENT_PROBE FAIL" in text:
            raise RuntimeError("ordinary diagnostic failed; inspect " + str(log))
        lines = [line.split("CUSTODY_ORDINARY_ITEM_PROBE ", 1)[1]
                 for line in text.splitlines() if "CUSTODY_ORDINARY_ITEM_PROBE " in line]
        if lines:
            break
        if time.monotonic() >= deadline:
            raise TimeoutError("ordinary diagnostic did not complete; inspect " + str(log))
        time.sleep(0.2)
    if len(lines) != 1 or not lines[0].startswith(("ordinary-item=REFUSED:", "ordinary-item=PROJECTED_NOT_QUALIFIED ")):
        raise AssertionError("missing/duplicate/malformed ordinary diagnostic")
    if " retainedOriginal=true productionQualified=false components=" not in lines[0]:
        raise AssertionError("ordinary diagnostic did not retain original storage")
    server = owned_state / "paper/versions/1.21.8/paper-1.21.8.jar"
    with server.open("rb") as stream:
        actual = hashlib.file_digest(stream, "sha256").hexdigest()
    if actual != SERVER_SHA:
        raise AssertionError("unexpected server bytes: " + actual)
    return {"result": "ordinary-item-diagnostic-not-qualification", "productionGrants": False,
            "serverSha256": actual, "observations": lines, "ownedState": str(owned_state)}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", required=True, type=Path)
    parser.add_argument("--native", action="store_true", help="test partial native semantic entries with a separate TEST ledger")
    parser.add_argument("--skip-rarity", action="store_true", help="focused incremental capture only; explicitly omits prior rarity proof, never full qualification")
    parser.add_argument("--prewarm", action="store_true", help="generate ONLY this fresh owned world before instrumented startup")
    parser.add_argument("--probe-seconds", type=int, default=30, help="bounded fixture execution deadline, 1..300 seconds (not a soak)")
    parser.add_argument("--ordinary-item", action="store_true", help="focused original-stack refusal diagnosis ONLY; requires --native, no qualification")
    args = parser.parse_args()
    if args.ordinary_item and (not args.native or args.skip_rarity):
        parser.error("--ordinary-item requires --native and cannot combine --skip-rarity")
    if args.skip_rarity and not args.native:
        parser.error("--skip-rarity requires --native")
    if not 1 <= args.probe_seconds <= 300:
        parser.error("--probe-seconds must be in 1..300")
    source_paths = [ROOT / "adapter/custody/probe_events.py",
                    ROOT / "demo/server.sh",
                    ROOT / "adapter/src/conformance/java/com/softmax/craftmax/fixture/CustodyEventProbe.java",
                    ROOT / "adapter/src/conformance/java/com/softmax/craftmax/fixture/CustodyLanguageProbe.java",
                    ROOT / "adapter/src/conformance/java/com/softmax/craftmax/fixture/CustodyPdcStringProbe.java",
                    ROOT / "adapter/src/conformance/java/com/softmax/craftmax/fixture/CustodyEmptyComponentProbe.java",
                    ROOT / "adapter/src/conformance/java/com/softmax/craftmax/fixture/CustodyResourceLocationProbe.java",
                    ROOT / "adapter/src/conformance/java/com/softmax/craftmax/fixture/CustodyRarityProbe.java",
                    ROOT / "adapter/src/conformance/java/com/softmax/craftmax/fixture/CustodyEnchantmentsProbe.java",
                    ROOT / "adapter/src/conformance/java/com/softmax/craftmax/fixture/CustodyItemNameProbe.java",
                    ROOT / "adapter/src/conformance/java/com/softmax/craftmax/fixture/CustodyEntityRegistrationProbe.java",
                    ROOT / "adapter/src/conformance/java/com/softmax/craftmax/fixture/CustodyContainerListProbe.java",
                    ROOT / "adapter/src/conformance/java/com/softmax/craftmax/fixture/CustodyBarrelTerminalProbe.java",
                    ROOT / "adapter/src/conformance/java/com/softmax/craftmax/fixture/CustodyEquipmentWriterProbe.java",
                    ROOT / "adapter/src/conformance/java/com/softmax/craftmax/fixture/ProtectionFixture.java"]
    source_paths += sorted((ROOT / "adapter/src/main/java").rglob("*.java"))
    source_paths += [ROOT / "adapter/build.gradle", ROOT / "adapter/custody/build.gradle"]
    if args.native:
        source_paths += sorted((ROOT / "adapter/custody/src/main/java").rglob("*.java"))
        source_paths += sorted((ROOT / "adapter/custody/src/nativeProbe/java").rglob("*.java"))
    def source_hashes():
        return {str(path.relative_to(ROOT)): hashlib.sha256(path.read_bytes()).hexdigest() for path in source_paths}
    built_sources = source_hashes()
    # Never reuse a caller's server state, ports, or running process.
    owned_state = Path(tempfile.mkdtemp(prefix="custody-event-probe-"))
    paper = owned_state / "paper"
    paper.mkdir()
    (paper / ".custody-event-probe").write_text("disposable-event-probe\n")
    sockets = [socket.socket() for _ in range(3)]
    try:
        for sock in sockets:
            sock.bind(("127.0.0.1", 0))
        ports = [sock.getsockname()[1] for sock in sockets]
    finally:
        for sock in sockets:
            sock.close()
    env = os.environ.copy()
    for key in list(env):
        if key.startswith("CRAFTMAX_") or key in {"PAPER_JAR", "JAVA", "ADAPTER_JAR", "WHITELIST", "ADAPTER_AUTH", "SERVER_NAME"}:
            del env[key]
    env.update(CRAFTMAX_STATE=str(owned_state), BIND="127.0.0.1", MC_PORT=str(ports[0]),
               RCON_PORT=str(ports[1]), ADAPTER_PORT=str(ports[2]), CRAFTMAX_STARTUP_SECONDS="420")
    # Do not inherit another agent/monitor. This test intentionally isolates the
    # event-only mechanism, not the incomplete generic startup transformer.
    env["JAVA_TOOL_OPTIONS"] = ("-XX:ActiveProcessorCount=4 -Dcraftmax.custody.eventProbe=true "
                                f"-Dcraftmax.custody.eventProbeRoot={paper}")
    env.pop("JDK_JAVA_OPTIONS", None)
    if args.skip_rarity:
        env["JAVA_TOOL_OPTIONS"] += " -Dcraftmax.custody.skipRarityProbe=true"
    env.pop("_JAVA_OPTIONS", None)
    if args.ordinary_item:
        env["JAVA_TOOL_OPTIONS"] += " -Dcraftmax.custody.ordinaryItemProbe=true"
    result = None
    try:
        subprocess.run([str(ROOT / "adapter/gradlew"), "-p", str(ROOT / "adapter"),
                        "--no-daemon", "--max-workers=2", "jar"], cwd=ROOT, env=env, check=True)
        if args.native:
            subprocess.run([str(ROOT / "adapter/gradlew"), "-p", str(ROOT / "adapter/custody"),
                            "--no-daemon", "--max-workers=2", "nativeProbeJar"], cwd=ROOT, env=env, check=True)
            probe_jar = ROOT / "adapter/custody/build/libs/craftmax-custody-native-probe.jar"
            monitor_jar = ROOT / "adapter/custody/build/libs/craftmax-custody-monitor.jar"
            env["JAVA_TOOL_OPTIONS"] += (f" -javaagent:{probe_jar}={monitor_jar}"
                                          " -Dcraftmax.custody.nativeProbe=true")
        if args.prewarm:
            warm = env.copy()
            warm["JAVA_TOOL_OPTIONS"] = "-XX:ActiveProcessorCount=2"
            subprocess.run([str(ROOT / "demo/server.sh"), "up"], cwd=ROOT, env=warm, check=True, timeout=480)
            subprocess.run([str(ROOT / "demo/server.sh"), "down"], cwd=ROOT, env=warm, check=True, timeout=60)
            (owned_state / "paper.log").rename(owned_state / "prewarm.log")
        subprocess.run([str(ROOT / "demo/server.sh"), "up"], cwd=ROOT, env=env, check=True, timeout=480)
        if args.ordinary_item:
            result = ordinary_result(owned_state, args.probe_seconds)
            if built_sources != source_hashes():
                raise AssertionError("ordinary diagnostic sources changed during execution")
            result["sourceSha256"] = built_sources
        else:
            log = owned_state / "paper.log"
            deadline = time.monotonic() + args.probe_seconds
            while True:
                text = log.read_text(errors="replace")
                if "CUSTODY_EVENT_PROBE FAIL" in text:
                    raise RuntimeError("probe failed; inspect owned log at " + str(log))
                if "CUSTODY_EVENT_PROBE PASS negative-qualification" in text:
                    break
                if time.monotonic() >= deadline:
                    raise TimeoutError("probe did not complete; inspect " + str(log))
                time.sleep(0.2)
            lines = [line.split("CUSTODY_EVENT_PROBE ", 1)[1] for line in text.splitlines() if "CUSTODY_EVENT_PROBE " in line]
            operations = re.findall(r"operation=([^ ]+) events=(\{[^\n]*\})", "\n".join(lines))
            if len(operations) != len(OPERATIONS) or {name for name, _ in operations} != OPERATIONS:
                raise AssertionError("missing/duplicate probe operations: " + repr(operations))
            if any(events != "{}" for _, events in operations):
                raise AssertionError("an operation unexpectedly emitted events")
            required = ["control=InventoryMoveItemEvent cancelled=true observed=1",
                        "identity-replaced=left contents-identical=true",
                        "identity-replaced=right contents-identical=true"]
            if not all(line in lines for line in required):
                raise AssertionError("missing positive control or replacement identity evidence")
            if not any("server=1.21.8-60-29c8822 (MC: 1.21.8) productionGrants=false" in line for line in lines):
                raise AssertionError("unexpected Paper runtime")
            server = paper / "versions/1.21.8/paper-1.21.8.jar"
            actual_sha = hashlib.file_digest(server.open("rb"), "sha256").hexdigest()
            if actual_sha != SERVER_SHA:
                raise AssertionError("unexpected server bytes: " + actual_sha)
            if args.native:
                verify_item_name(lines)
                grants = re.findall(r"native-grant=([^ ]+) state=HELD oldValid=true", "\n".join(lines))
                for case, state in (("empty-real-anchor-receipt-stale-missing", "HELD"),
                                    ("registered-session-task-commit-consumed", "HELD"),
                                    ("default-policy-denied", "LOST"),
                                    ("equal-foreign-setter", "LOST"),
                                    ("retained-map-equal", "LOST"), ("equal-owner-edge", "LOST")):
                    matches = [line for line in lines if line.startswith(f"native-equipment-writer={case} ")]
                    if len(matches) != 1 or f"state={state} oldValid={'true' if state == 'HELD' else 'false'}" not in matches[0]:
                        raise AssertionError("missing/duplicate equipment writer evidence: " + case)
                rarity_fields = [f"rarity-{f}" for f in ("id", "name", "color", "enum-name", "enum-ordinal")]
                rarity_fields += [f"color-{f}" for f in ("name", "code", "isFormat", "toString", "id", "color", "enum-name", "enum-ordinal")]
                rarity_fields += ["rgb-value", "rarity-enum-bytes", "rarity-own-bytes", "color-enum-bytes", "color-own-bytes", "color-display-bytes"]
                for rarity in (() if args.skip_rarity else ("COMMON", "UNCOMMON", "RARE", "EPIC")):
                    expected = [f"{rarity}-original-readers-and-unrelated-held"]
                    expected += [f"{rarity}-{field}-{mode}" for field in rarity_fields for mode in ("identical", "helper-denied")]
                    for case in expected:
                        state = "HELD" if case.endswith("unrelated-held") else "LOST"
                        matches = [line for line in lines if line.startswith(f"native-rarity={case} state={state} oldValid={'true' if state == 'HELD' else 'false'} ")]
                        if len(matches) != 1:
                            raise AssertionError("missing/duplicate original rarity proof: " + case)
                losses = re.findall(r"native-revoked=([^ ]+) state=LOST oldValid=false", "\n".join(lines))
                enchants = [line for line in lines if line.startswith("native-enchantments=")]
                omitted_captures = [line for line in lines if line.startswith("enchantments-inaccessible-capture=")]
                if omitted_captures != ["enchantments-inaccessible-capture=arg$1 productionQualified=false"]:
                    raise AssertionError("unexpected inaccessible enchantment capture census")
                if len(enchants) != 36 or len(set(line.split(" state=", 1)[0] for line in enchants)) != 36:
                    raise AssertionError("incomplete/duplicate original enchantment alias proof")
                for line in enchants:
                    held = line.startswith(("native-enchantments=original-readers-", "native-enchantments=original-stack-"))
                    if ("state=HELD oldValid=true" if held else "state=LOST oldValid=false") not in line:
                        raise AssertionError("wrong original enchantment custody: " + line)
                if set(grants) != OPERATIONS or set(losses) != OPERATIONS or len(grants) != 6 or len(losses) != 6:
                    raise AssertionError("incomplete native grant/loss evidence")
                for unrelated_case in ("detached-chest-snapshots", "other-world-cell", "other-equipment", "other-pdc-and-copy-source"):
                    if not any(f"native-unrelated={unrelated_case} state=HELD oldValid=true" in line for line in lines):
                        raise AssertionError("missing scoped native non-revocation: " + unrelated_case)
                if not any("native-helper=exact-pdc-commit state=HELD oldValid=true" in line for line in lines):
                    raise AssertionError("missing exact native helper-commit positive control")
                for alias_case in ("nested-int-array-identical", "nested-long-array-identical", "removed-old-nested-byte-array",
                                   "fastutil-key-backing-array-identical", "fastutil-value-backing-array-identical",
                                   "retained-list-iterator-identical", "raw-pdc-map-iterator-remove",
                                   "retained-pdc-map-reference-identical", "reflected-pdc-map-identical"):
                    if not any(f"native-alias-fenced={alias_case} state=LOST oldValid=false" in line for line in lines):
                        raise AssertionError("missing nested/retained alias fence: " + alias_case)
                if not any("native-alias-fenced=retained-pdc-byte-array-ABA state=LOST oldValid=false" in line for line in lines):
                    raise AssertionError("missing executed retained-alias synchronous fence")
                for item_case, expected in (("actual-empty-prototype-identical-count", "state=LOST oldValid=false"),
                                            ("actual-empty-prototype-helper-and-stale-denial", "state=HELD oldValid=true")):
                    if not any(f"native-item={item_case} {expected}" in line for line in lines):
                        raise AssertionError("missing actual narrow item storage proof: " + item_case)
                for palette_case, expected in (("actual-world-identical-raw-long", "state=LOST oldValid=false"),
                                               ("actual-world-helper-and-stale-denial", "state=HELD oldValid=true"),
                                               ("retained-old-world-long", "state=LOST oldValid=false"),
                                               ("published-world-long", "state=LOST oldValid=false"),
                                               ("actual-grown-hash-keys", "state=LOST oldValid=false"),
                                               ("actual-grown-hash-values", "state=LOST oldValid=false"),
                                               ("actual-grown-hash-byId", "state=LOST oldValid=false")):
                    if not any(f"native-palette={palette_case} stateEvidence={expected}" in line for line in lines):
                        raise AssertionError("missing actual world palette-storage proof: " + palette_case)
                for owner_case, expected in (("unrelated-entity-tick", "state=HELD oldValid=true"),
                                             ("identical-pdc-edge", "state=LOST oldValid=false"),
                                             ("helper-identical-pdc-edge", "state=HELD oldValid=true"),
                                             ("unrelated-section-counts", "state=HELD oldValid=true"),
                                             ("identical-section-states-edge", "state=LOST oldValid=false"),
                                             ("helper-section-replacement", "state=HELD oldValid=true"),
                                             ("retained-old-section-alias", "state=LOST oldValid=false"),
                                             ("published-new-section-alias", "state=LOST oldValid=false")):
                    if not any(f"native-owner={owner_case} {expected}" in line for line in lines):
                        raise AssertionError("missing actual native owner-edge proof: " + owner_case)
                for chunk_case, expected in (("unrelated-dirty-flag", "state=HELD oldValid=true"),
                                             ("authoritative-identical-count", "state=LOST oldValid=false"),
                                             ("identical-sections-edge", "state=LOST oldValid=false"),
                                             ("identical-section-array-entry", "state=LOST oldValid=false"),
                                             ("identical-loaded-lifecycle-edge", "state=LOST oldValid=false"),
                                             ("helper-count-and-stale-denial", "state=HELD oldValid=true")):
                    if not any(f"native-chunk={chunk_case} {expected}" in line for line in lines):
                        raise AssertionError("missing actual transactional chunk ownership proof: " + chunk_case)
                for registration_case in ("unrelated-dirty-flag", "identical-holder-chunk", "identical-unloaded",
                                          "identical-currentFullChunkStatus", "identical-world-cache",
                                          "identical-registry-table", "identical-bucket", "identical-native-map-put"):
                    expected = "state=HELD oldValid=true" if registration_case == "unrelated-dirty-flag" else "state=LOST oldValid=false"
                    matches = [line for line in lines if line.startswith(f"native-registration={registration_case} {expected}")]
                    if len(matches) != 1:
                        raise AssertionError("missing/duplicate native registration proof: " + registration_case)
                for completion_case in ("identical-lastChunkCompletion", "identical-chunkCompletions", "identical-currentGenStatus",
                                        "identical-completion-entry", "identical-status-entry", "identical-status-index",
                                        "identical-imposter-wrapped", "identical-imposter-allowWrites", "actual-holder-readers"):
                    expected = "state=HELD oldValid=true" if completion_case == "actual-holder-readers" else "state=LOST oldValid=false"
                    matches = [line for line in lines if line.startswith(f"native-completion={completion_case} {expected}")]
                    if len(matches) != 1:
                        raise AssertionError("missing/duplicate native completion proof: " + completion_case)
                for membership_case in ("actual-readers", "identical-map-put-left", "identical-map-put-right",
                                        "retained-entry-identical", "identical-entity-level", "identical-entity-worldPosition",
                                        "identical-entity-remove", "identical-entity-blockState", "identical-blockEntities",
                                        "identical-pendingBlockEntities", "identical-capturedTileEntities", "retained-key-view-remove",
                                        "retained-iterator-remove", "fixture-replace-left", "fixture-replace-right"):
                    expected = "state=HELD oldValid=true" if membership_case == "actual-readers" else "state=LOST oldValid=false"
                    matches = [line for line in lines if line.startswith(f"native-membership={membership_case} {expected}")]
                    if len(matches) != 1:
                        raise AssertionError("missing/duplicate native membership proof: " + membership_case)
                for category, cases in {
                    "entity-registration": ("original-id-uuid-readers-held", "original-helper-and-lookup-retained",
                                            "uuid-map-put-identical", "uuid-entry-setValue-identical") + tuple(
                        f"{field}-identical" for field in ("entity", "bukkitEntity", "level", "id", "uuid", "valid", "removalReason",
                        "chunkStatus", "updatingSectionStatus", "entityLookup", "world", "entityById", "entityByUUID", "serverWorld", "mostSigBits", "leastSigBits")),
                    "resource-location": tuple(
                        f"{item}-{case}"
                        for item in ("STONE", "DIRT", "COBBLESTONE", "OAK_PLANKS")
                        for case in ("original-readers-and-unrelated-held", "original-prototype-and-storage-retained") + tuple(
                            f"{field}-{operation}"
                            for field in ("namespace", "path", "path-hash", "path-coder", "namespace-bytes", "path-bytes")
                            for operation in ("identical", "helper-denied"))),
                    "empty-component": ("original-readers-and-unrelated-held", "backing-zero-bulk-identical",
                                        "backing-zero-bulk-helper-denied", "empty-set-remove-attempt",
                                        "original-prototype-and-storage-retained") + tuple(
                        f"{field}-{operation}"
                        for field in ("modifiers", "hiddenComponents", "hideTooltip", "elements", "allowNulls")
                        for operation in ("identical", "helper-denied")),
                    "pdc-string": ("readers-and-unrelated-held", "helper-publication-and-stale-denial-held",
                                   "tag-value-attempt-denied", "published-value-bytes", "removed-old-value-bytes", "removed-key-bytes") + tuple(
                        f"{target}-{field}-{operation}"
                        for target in ("key", "value")
                        for field in ("value", "coder", "hash", "hashIsZero", "bytes")
                        for operation in ("identical", "helper-denied")),
                    "string": ("readers-and-unrelated-held",) + tuple(
                        f"{target}-{field}-{operation}"
                        for target in ("key", "value", "utf16")
                        for field in ("value", "coder", "hash", "hashIsZero", "bytes")
                        for operation in ("identical", "helper-denied")),
                    "language": ("actual-lookup-and-unrelated-held", "identical-capture", "identical-map-table",
                                 "identical-map-size", "identical-occupied-slot", "identical-spare-slot", "helper-capture-denied",
                                 "helper-map-table-denied", "helper-map-size-denied", "helper-occupied-slot-denied", "helper-spare-slot-denied"),
                    "static": ("actual-language-reader-held", "actual-language-identical-inject-lost",
                               "actual-language-identical-reflection-lost", "actual-language-helper-cannot-borrow-lost"),
                    "instruction": ("original-held", "terminal-gap-denied", "fresh-generation-held",
                                    "old-commit-denied", "actual-pdc-commit-held", "foreign-identical-lost"),
                    "alternative": ("actual-section-readers-false", "actual-section-readers-true", "identical-own-sections-edge", "identical-own-section-slot",
                                    "identical-own-count", "actual-own-storage-set", "helper-own-count-and-stale-denial"),
                    "address": ("atomic-reader-and-palette", "identical-fresh-wrapper-set"),
                    "container-list": ("original-empty-list-readers-unrelated-held", "original-list-equal", "sublist-equal",
                                       "reverse-list-equal", "checked-synchronized-sublist-equal", "retained-iterator-equal",
                                       "retained-subiterator-equal", "retained-reverseiterator-equal", "retained-checkediterator-equal",
                                       "original-backing-equal", "generated-array-backing-equal", "stream-generated-backing-equal",
                                       "original-items-edge-equal", "exact-helper-original-receipt-stale-denial"),
                    "barrel-terminal": ("original-readers-unrelated-held", "equal-items", "equal-components",
                                        "equal-persistentDataContainer", "equal-maxStack", "equal-lootTable", "equal-lootTableSeed",
                                        "equal-retained-list-alias", "equal-original-backing", "original-helper-receipt-stale-denial"),
                }.items():
                    for case in cases:
                        if category == "instruction":
                            matches = [line for line in lines if line == f"native-instruction={case}" or line.startswith(f"native-instruction={case} ")]
                            if len(matches) != 1:
                                raise AssertionError(f"missing/duplicate native instruction proof: {case}")
                            continue
                        held = (category == "resource-location" and case.endswith(("-original-readers-and-unrelated-held", "-original-prototype-and-storage-retained"))) or case in {"original-id-uuid-readers-held", "original-helper-and-lookup-retained", "original-readers-and-unrelated-held", "original-prototype-and-storage-retained", "readers-and-unrelated-held", "helper-publication-and-stale-denial-held", "actual-language-reader-held", "actual-lookup-and-unrelated-held", "actual-section-readers-false", "actual-section-readers-true", "helper-own-count-and-stale-denial", "atomic-reader-and-palette"}
                        expected = "state=HELD oldValid=true" if held else "state=LOST oldValid=false"
                        if category == "container-list" and case in {"original-empty-list-readers-unrelated-held", "exact-helper-original-receipt-stale-denial"}:
                            expected = "state=HELD oldValid=true"
                        if category == "barrel-terminal" and case in {"original-readers-unrelated-held", "original-helper-receipt-stale-denial"}:
                            expected = "state=HELD oldValid=true"
                        matches = [line for line in lines if line.startswith(f"native-{category}={case} {expected}")]
                        if len(matches) != 1:
                            raise AssertionError(f"missing/duplicate native {category} proof: {case}")
            result = {"result": "partial-native-fences-with-pdc-graph" if args.native else "event-only-custody-disproved", "productionGrants": False,
                      "serverSha256": actual_sha, "operations": operations, "observations": lines,
                      "ownedState": str(owned_state)}
            result["prewarmedOwnedWorld"] = args.prewarm
            result["omittedProofs"] = (["rarity"] if args.skip_rarity else []) + (
                ["java.base-hidden-comparator-capture"] if args.native else [])
            result["probeDeadlineSeconds"] = args.probe_seconds
            if built_sources != source_hashes():
                raise AssertionError("probe source changed during build/execution; evidence cannot describe one input")
            result["sourceSha256"] = built_sources
    finally:
        subprocess.run([str(ROOT / "demo/server.sh"), "down"], cwd=ROOT, env=env, check=True, timeout=60)
        cleanup_deadline = time.monotonic() + 15
        while True:
            open_ports = []
            for port in ports:
                with socket.socket() as sock:
                    sock.settimeout(0.2)
                    if sock.connect_ex(("127.0.0.1", port)) == 0:
                        open_ports.append(port)
            if not open_ports:
                break
            if time.monotonic() >= cleanup_deadline:
                raise AssertionError(f"owned probe ports remain open: {open_ports}")
            time.sleep(0.1)
    result["cleanupVerified"] = True
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(json.dumps(result, indent=2) + "\n")
    print(json.dumps(result, indent=2))


if __name__ == "__main__":
    main()
