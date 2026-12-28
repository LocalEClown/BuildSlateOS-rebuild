"""Regression tests for v0.9.14 Native Shell PySide6/QML startup safety.

Guards against the v0.9.13 startup crash (Signal(str, 'QVariant') failing on
Fedora PySide6 6.7/6.8+) and statically validates every QML <-> ShellBridge,
Main.qml <-> child component, Theme.qml, and QML syntax contract so broken
native shell builds can never ship silently.
"""

import ast
import pathlib
import re
import sys
import unittest

REPO_ROOT = pathlib.Path(__file__).resolve().parents[2]
DE_ROOT = REPO_ROOT / "buildslate-de"
NATIVE_ROOT = DE_ROOT / "native"
SHELL_DIR = NATIVE_ROOT / "ui" / "shell"
THEME_QML = NATIVE_ROOT / "ui" / "tokens" / "Theme.qml"
MAIN_PY = SHELL_DIR / "main.py"

for p in (str(DE_ROOT), str(NATIVE_ROOT)):
    if p not in sys.path:
        sys.path.insert(0, p)

import launcher  # noqa: E402
from services.library_client import build_tabs, enrich_item_for_qml, extract_ui_tokens  # noqa: E402
from version import VERSION as NATIVE_VERSION  # noqa: E402


def _parse_shell_bridge():
    tree = ast.parse(MAIN_PY.read_text(encoding="utf-8"))
    bridge = next(
        n for n in ast.walk(tree)
        if isinstance(n, ast.ClassDef) and n.name == "ShellBridge"
    )
    signals = {}
    props = set()
    slots = {}
    methods = {}
    for item in bridge.body:
        if isinstance(item, ast.Assign):
            for t in item.targets:
                if (
                    isinstance(t, ast.Name)
                    and isinstance(item.value, ast.Call)
                    and getattr(item.value.func, "id", None) == "Signal"
                ):
                    signals[t.id] = (item.lineno, [ast.unparse(a) for a in item.value.args])
        elif isinstance(item, ast.FunctionDef):
            n_total = len(item.args.args) - 1
            n_def = len(item.args.defaults)
            methods[item.name] = (n_total - n_def, n_total)
            for d in item.decorator_list:
                if isinstance(d, ast.Call):
                    fn = getattr(d.func, "id", None)
                    if fn == "Property":
                        props.add(item.name)
                    elif fn == "Slot":
                        slots[item.name] = (
                            item.lineno,
                            [ast.unparse(a) for a in d.args],
                            n_total,
                        )
    return bridge, signals, props, slots, methods


class NativeShellStartupSafetyTests(unittest.TestCase):
    def test_versions_synced_at_0917(self):
        self.assertEqual(launcher.VERSION, "0.9.21")
        self.assertEqual(NATIVE_VERSION, "0.9.21")

    def test_no_string_or_qvariant_in_pyside6_signals(self):
        """PySide6 6.7/6.8+ crashes when Signal/Property uses 'QVariant' string types."""
        main_src = MAIN_PY.read_text(encoding="utf-8")
        self.assertNotIn("QVariant", main_src, "main.py must not use QVariant string type hints")
        _, signals, _, _, _ = _parse_shell_bridge()
        self.assertIn("_optionsDataFromThread", signals)
        self.assertEqual(signals["_optionsDataFromThread"][1], ["str", "object"])
        for name, (ln, args) in signals.items():
            for a in args:
                self.assertFalse(
                    "'" in a or '"' in a or "QVariant" in a,
                    f"Signal {name} at line {ln} uses unsafe string/QVariant type {a!r}",
                )

    def test_slots_arity_and_concrete_app_audio_signatures(self):
        _, _, _, slots, _ = _parse_shell_bridge()
        for name, (ln, args, py_argc) in slots.items():
            self.assertEqual(
                len(args),
                py_argc,
                f"@Slot on {name} (line {ln}) declares {len(args)} args but def takes {py_argc}",
            )
            for a in args:
                self.assertFalse(
                    "QVariant" in a or "'" in a or '"' in a,
                    f"@Slot on {name} (line {ln}) uses unsafe string/QVariant type {a!r}",
                )
        self.assertEqual(slots["setAppAudioVolume"][1], ["str", "int"])
        self.assertEqual(slots["toggleAppAudioMute"][1], ["str", "bool"])
        self.assertEqual(slots["runQuickAction"][1], ["str", "object"])
        self.assertEqual(slots["updateUiSetting"][1], ["str", "object"])

    def test_web_to_native_switch_and_ci_qml_check(self):
        main_src = MAIN_PY.read_text(encoding="utf-8")
        self.assertIn('"--check-qml"', main_src)
        self.assertIn("QML check passed: Main.qml loaded cleanly.", main_src)
        self.assertIn("write_force_native(False)", main_src)

        shell_py = (DE_ROOT / "session" / "buildslate-de-shell.py").read_text(encoding="utf-8")
        self.assertIn("webview.set_zoom_level(1.0)", shell_py)
        self.assertIn("view.setZoomFactor(1.0)", shell_py)

        app_js = (DE_ROOT / "js" / "app.js").read_text(encoding="utf-8")
        self.assertIn("Math.max(0.45, Math.min(1.15, ratio))", app_js)
        self.assertIn("syncViewportScaleNow", app_js)

        launcher_src = (DE_ROOT / "launcher.py").read_text(encoding="utf-8")
        self.assertIn("last-native-error.txt", launcher_src)
        self.assertIn('env.pop("COUCH_DE_SHELL_ACTIVE", None)', launcher_src)
        self.assertIn("elapsed < 15.0", launcher_src)
        self.assertIn("_read_last_native_error()", launcher_src)
        self.assertIn('"--force-native"', launcher_src)
        self.assertIn("force-native", launcher_src)
        self.assertIn("_prompt_force_native_failure", launcher_src)

        desktop_js = (DE_ROOT / "js" / "desktop.js").read_text(encoding="utf-8")
        self.assertIn("Web shell stayed open.", desktop_js)
        self.assertIn("8000", desktop_js)
        self.assertIn("setForceNative", desktop_js)

        index_html = (DE_ROOT / "index.html").read_text(encoding="utf-8")
        self.assertIn("guide-force-native-btn", index_html)

        release_yml = (REPO_ROOT / ".github" / "workflows" / "release.yml").read_text(encoding="utf-8")
        self.assertIn("verify-native-qml:", release_yml)
        self.assertIn("python3 buildslate-de/native/ui/shell/main.py --check-qml", release_yml)
        self.assertIn("needs: [build-overlay]", release_yml)
        self.assertIn('make_latest: "true"', release_yml)
        self.assertNotIn("needs: [build-overlay, verify-native-qml]", release_yml)

    def test_force_native_helper_roundtrip(self):
        import tempfile
        from services.ui_mode import read_force_native, should_launch_native, write_force_native

        with tempfile.TemporaryDirectory() as tmp:
            fp = pathlib.Path(tmp) / "force-native"
            self.assertFalse(read_force_native(fp))
            self.assertTrue(write_force_native(True, fp))
            self.assertTrue(read_force_native(fp))
            self.assertTrue(
                should_launch_native(
                    native_entry_exists=True,
                    pyside6_available=True,
                    mode="legacy",
                    force_legacy=True,
                    force_native=True,
                )
            )
            self.assertTrue(write_force_native(False, fp))
            self.assertFalse(read_force_native(fp))

    def test_native_launch_fallback_profiles_and_diagnostics(self):
        profiles = launcher._build_native_shell_launch_profiles(
            {"WAYLAND_DISPLAY": "wayland-0", "DISPLAY": ":0"}
        )
        labels = [p[0] for p in profiles]
        self.assertEqual(labels, ["wayland;xcb", "xcb", "xcb+software"])
        self.assertEqual(profiles[1][1]["QT_QPA_PLATFORM"], "xcb")
        self.assertEqual(profiles[2][1]["QT_QUICK_BACKEND"], "software")
        self.assertEqual(profiles[2][1]["QSG_RHI_BACKEND"], "software")

        x11_profiles = launcher._build_native_shell_launch_profiles({"DISPLAY": ":0"})
        self.assertEqual([p[0] for p in x11_profiles], ["xcb", "xcb+software"])

        main_src = MAIN_PY.read_text(encoding="utf-8")
        self.assertIn("faulthandler.enable(file=sys.stderr, all_threads=True)", main_src)

        install_sh = (DE_ROOT / "install-de.sh").read_text(encoding="utf-8")
        update_sh = (DE_ROOT / "update-de.sh").read_text(encoding="utf-8")
        self.assertIn("qt6-qtwayland", install_sh)
        self.assertIn("qt6-qtwayland", update_sh)

        index_html = (DE_ROOT / "index.html").read_text(encoding="utf-8")
        app_js = (DE_ROOT / "js" / "app.js").read_text(encoding="utf-8")
        self.assertIn("guide-native-copy-btn", index_html)
        self.assertIn("guide-native-copy-btn", app_js)

    def test_signal_emit_and_connect_arity(self):
        bridge, signals, _, _, methods = _parse_shell_bridge()
        for node in ast.walk(bridge):
            if isinstance(node, ast.Call) and isinstance(node.func, ast.Attribute):
                if node.func.attr == "emit" and isinstance(node.func.value, ast.Attribute):
                    sname = node.func.value.attr
                    if sname in signals:
                        expected = len(signals[sname][1])
                        self.assertEqual(
                            len(node.args),
                            expected,
                            f"Line {node.lineno}: {sname}.emit() passed {len(node.args)} args, expected {expected}",
                        )
                elif node.func.attr == "connect" and isinstance(node.func.value, ast.Attribute):
                    sname = node.func.value.attr
                    if sname in signals and node.args and isinstance(node.args[0], ast.Attribute):
                        mname = node.args[0].attr
                        if mname in methods:
                            lo, hi = methods[mname]
                            argc = len(signals[sname][1])
                            self.assertTrue(
                                lo <= argc <= hi,
                                f"Line {node.lineno}: {sname}({argc}) connected to {mname}({lo}..{hi})",
                            )

    def test_all_qml_bridge_and_theme_references_exist(self):
        _, signals, props, slots, _ = _parse_shell_bridge()
        theme_src = THEME_QML.read_text(encoding="utf-8")
        theme_syms = set(re.findall(r"(?:readonly\s+)?property\s+\S+\s+(\w+)\s*:", theme_src))
        theme_syms |= set(re.findall(r"\bfunction\s+(\w+)\s*\(", theme_src))

        for qml in sorted(SHELL_DIR.glob("*.qml")):
            txt = qml.read_text(encoding="utf-8")
            for m in re.finditer(r"\bbridge\.(\w+)\s*(\()?", txt):
                name, is_call = m.group(1), bool(m.group(2))
                if is_call:
                    self.assertTrue(
                        name in slots or name in signals,
                        f"{qml.name}: missing bridge slot/signal bridge.{name}()",
                    )
                else:
                    self.assertTrue(
                        name in props or name in signals or name in slots or name.startswith("on"),
                        f"{qml.name}: missing bridge property bridge.{name}",
                    )
            for m in re.finditer(r"\bTheme\.(\w+)", txt):
                self.assertIn(
                    m.group(1),
                    theme_syms,
                    f"{qml.name}: missing Theme.{m.group(1)} in Theme.qml",
                )

    def test_main_qml_child_component_bindings_exist(self):
        comp_props = {}
        comp_signals = {}
        for qml in sorted(SHELL_DIR.glob("*.qml")):
            txt = qml.read_text(encoding="utf-8")
            comp_props[qml.stem] = set(re.findall(r"^    (?:readonly\s+)?property\s+\S+\s+(\w+)\s*:", txt, re.M))
            comp_signals[qml.stem] = set(re.findall(r"^    signal\s+(\w+)\s*\(", txt, re.M))

        main_txt = (SHELL_DIR / "Main.qml").read_text(encoding="utf-8")
        base_item_props = {
            "id", "anchors", "width", "height", "x", "y", "z", "visible",
            "opacity", "enabled", "focus", "clip", "scale", "rotation",
            "Layout", "Keys", "state", "states", "transitions", "layer",
        }
        for comp in comp_props:
            if comp == "Main":
                continue
            for m in re.finditer(rf"^\s*{comp}\s*\{{", main_txt, re.M):
                depth = 0
                i = m.end() - 1
                while i < len(main_txt):
                    ch = main_txt[i]
                    if ch == "{":
                        depth += 1
                    elif ch == "}":
                        depth -= 1
                        if depth == 0:
                            break
                    if depth == 1 and ch == "\n":
                        eol = main_txt.find("\n", i + 1)
                        if eol == -1:
                            eol = len(main_txt)
                        s = main_txt[i + 1 : eol].strip()
                        if s and not s.startswith("//") and not s.startswith("/*"):
                            pm = re.match(r"^([a-zA-Z_]\w*)(?:\.(\w+))?\s*:", s)
                            if pm:
                                key = pm.group(1)
                                if key in base_item_props:
                                    pass
                                elif key.startswith("on") and len(key) > 2 and key[2].isupper():
                                    sig = key[2].lower() + key[3:]
                                    if sig.endswith("Changed"):
                                        self.assertIn(sig[:-7], comp_props[comp] | base_item_props, f"Main.qml -> {comp}.{key}")
                                    else:
                                        self.assertIn(sig, comp_signals[comp], f"Main.qml -> {comp}.{key}")
                                else:
                                    self.assertIn(key, comp_props[comp], f"Main.qml -> {comp}.{key}")
                    i += 1

    def test_all_qml_files_have_balanced_delimiters_and_no_controls_import(self):
        for qml in list(sorted(SHELL_DIR.glob("*.qml"))) + [THEME_QML]:
            txt = qml.read_text(encoding="utf-8")
            self.assertNotIn("QtQuick.Controls", txt, f"{qml.name} must not depend on QtQuick.Controls")
            stack = []
            in_block = False
            for ln, line in enumerate(txt.splitlines(), 1):
                j = 0
                in_str = None
                while j < len(line):
                    c = line[j]
                    n = line[j + 1] if j + 1 < len(line) else ""
                    if in_block:
                        if c == "*" and n == "/":
                            in_block = False
                            j += 2
                            continue
                        j += 1
                        continue
                    if in_str:
                        if c == "\\":
                            j += 2
                            continue
                        if c == in_str:
                            in_str = None
                        j += 1
                        continue
                    if c == "/" and n == "/":
                        break
                    if c == "/" and n == "*":
                        in_block = True
                        j += 2
                        continue
                    if c in ('"', "'"):
                        in_str = c
                        j += 1
                        continue
                    if c in "([{":
                        stack.append((c, ln))
                    elif c in ")]}":
                        expected = {"(": ")", "[": "]", "{": "}"}
                        self.assertTrue(stack, f"{qml.name}:{ln} unexpected closing {c!r}")
                        open_c, open_ln = stack.pop()
                        self.assertEqual(
                            expected[open_c],
                            c,
                            f"{qml.name}:{ln} mismatched {c!r} for {open_c!r} opened at line {open_ln}",
                        )
                    j += 1
                self.assertIsNone(in_str, f"{qml.name}:{ln} unterminated string literal")
            self.assertEqual(stack, [], f"{qml.name} unclosed delimiters: {stack}")

    def test_main_py_flushes_startup_tracebacks(self):
        src = MAIN_PY.read_text(encoding="utf-8")
        self.assertIn("traceback.print_exc(file=sys.stderr)", src)
        self.assertIn("flush=True", src)

    def test_library_client_handles_null_or_malformed_config(self):
        for cfg in (
            {},
            {"theme": None, "guideWidth": None, "quickGridCols": None, "quickHiddenTiles": None, "performanceHud": None, "gamepad": None},
            {"theme": "midnight", "guideWidth": "invalid", "quickGridCols": "5", "quickHiddenTiles": "mute", "performanceHud": {"enabled": True, "position": None, "level": None}},
        ):
            tok = extract_ui_tokens(cfg)
            self.assertIn("guideWidth", tok)
            self.assertIn("quickGridCols", tok)
            enriched = enrich_item_for_qml({"id": "steam:1", "title": "Hades", "musicTrimStart": None}, cfg, set())
            self.assertEqual(enriched["id"], "steam:1")
            tabs = build_tabs([{"id": "steam:1", "title": "Hades", "source": "steam"}], cfg)
            self.assertGreaterEqual(len(tabs), 1)


if __name__ == "__main__":
    unittest.main()
