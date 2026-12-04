"""Apply native notification assets and location permissions after Capacitor creates platforms."""
from pathlib import Path
import hashlib
import json
import re
import shutil
import subprocess
import sys
import xml.etree.ElementTree as ET

ROOT = Path(__file__).resolve().parents[1]
SOUND_SOURCE = ROOT / "shuttle-notification.wav"
IOS_SOUND_NAME = "shuttle-notification.wav"
ANDROID_SOUND_NAME = "shuttle_notification.wav"
ICON_SOURCE = ROOT / "shuttle-app-icon.png"


def install_ios_app_icon() -> None:
    if sys.platform != "darwin":
        return
    if not ICON_SOURCE.is_file():
        raise FileNotFoundError(f"App icon image not found: {ICON_SOURCE}")

    icon_set = ROOT / "ios/App/App/Assets.xcassets/AppIcon.appiconset"
    icon_set.mkdir(parents=True, exist_ok=True)
    icon_path = icon_set / "AppIcon.png"
    subprocess.run(
        ["sips", "-z", "1024", "1024", str(ICON_SOURCE), "--out", str(icon_path)],
        check=True,
        capture_output=True,
        text=True,
    )
    contents = {
        "images": [
            {
                "filename": "AppIcon.png",
                "idiom": "universal",
                "platform": "ios",
                "size": "1024x1024",
            }
        ],
        "info": {"author": "xcode", "version": 1},
    }
    (icon_set / "Contents.json").write_text(json.dumps(contents, indent=2) + "\n")


def add_ios_sound_resource() -> None:
    project = ROOT / "ios/App/App.xcodeproj/project.pbxproj"
    if not project.exists():
        raise FileNotFoundError(f"Generated Xcode project not found: {project}")

    text = project.read_text()
    if f"{IOS_SOUND_NAME} in Resources" in text:
        return

    file_ref_id = hashlib.sha256(IOS_SOUND_NAME.encode()).hexdigest()[:24].upper()
    build_file_id = hashlib.sha256((IOS_SOUND_NAME + ":resources").encode()).hexdigest()[:24].upper()
    file_ref = (
        f'\t\t{file_ref_id} /* {IOS_SOUND_NAME} */ = '
        f'{{isa = PBXFileReference; lastKnownFileType = audio.wav; '
        f'path = "{IOS_SOUND_NAME}"; sourceTree = "<group>"; }};\n'
    )
    build_file = (
        f'\t\t{build_file_id} /* {IOS_SOUND_NAME} in Resources */ = '
        f'{{isa = PBXBuildFile; fileRef = {file_ref_id} /* {IOS_SOUND_NAME} */; }};\n'
    )

    for section_name, line in (("PBXFileReference", file_ref), ("PBXBuildFile", build_file)):
        section = re.search(
            rf"(\/\* Begin {section_name} section \*\/)([\s\S]*?)(\/\* End {section_name} section \*\/)",
            text,
        )
        if not section:
            raise RuntimeError(f"Could not find {section_name} section in generated Xcode project")
        text = text[:section.start(2)] + section.group(2) + line + text[section.end(2):]

    group_match = None
    for match in re.finditer(
        r"([A-F0-9]{24} /\* [^*]+ \*/ = \{\s*isa = PBXGroup;[\s\S]*?\n\s*\};)",
        text,
    ):
        if re.search(r"\bpath = App;", match.group(1)):
            group_match = match
            break
    if not group_match:
        raise RuntimeError("Could not find the generated iOS App group in project.pbxproj")
    group = group_match.group(1)
    children = re.search(r"(children = \()([\s\S]*?)(\n\s*\);)", group)
    if not children:
        raise RuntimeError("Could not find the App group children in project.pbxproj")
    group = (
        group[:children.start(2)]
        + children.group(2)
        + f"\n\t\t\t\t{file_ref_id} /* {IOS_SOUND_NAME} */,"
        + group[children.end(2):]
    )
    text = text[:group_match.start(1)] + group + text[group_match.end(1):]

    resources = re.search(
        r"(\/\* Begin PBXResourcesBuildPhase section \*\/)([\s\S]*?)(\/\* End PBXResourcesBuildPhase section \*\/)",
        text,
    )
    if not resources:
        raise RuntimeError("Could not find PBXResourcesBuildPhase in project.pbxproj")
    phase = re.search(
        r"([A-F0-9]{24} /\* [^*]+ \*/ = \{\s*isa = PBXResourcesBuildPhase;[\s\S]*?files = \()([\s\S]*?)(\);)",
        resources.group(2),
    )
    if not phase:
        raise RuntimeError("Could not find the iOS Resources build phase")
    phase_text = (
        resources.group(2)[:phase.start(2)]
        + phase.group(2)
        + f"\n\t\t\t\t{build_file_id} /* {IOS_SOUND_NAME} in Resources */,"
        + resources.group(2)[phase.end(2):]
    )
    text = text[:resources.start(2)] + phase_text + text[resources.end(2):]
    project.write_text(text)


def copy_notification_sounds() -> None:
    if not SOUND_SOURCE.is_file():
        raise FileNotFoundError(f"Notification sound asset not found: {SOUND_SOURCE}")

    ios_project = ROOT / "ios/App/App.xcodeproj/project.pbxproj"
    if ios_project.exists():
        ios_app = ROOT / "ios/App/App"
        ios_app.mkdir(parents=True, exist_ok=True)
        shutil.copy2(SOUND_SOURCE, ios_app / IOS_SOUND_NAME)
        add_ios_sound_resource()
        install_ios_app_icon()

    android_raw = ROOT / "android/app/src/main/res/raw"
    android_raw.mkdir(parents=True, exist_ok=True)
    shutil.copy2(SOUND_SOURCE, android_raw / ANDROID_SOUND_NAME)


def patch_ios() -> None:
    plist = ROOT / "ios/App/App/Info.plist"
    if plist.exists():
        text = plist.read_text()
        location_strings = {
            "NSLocationWhenInUseUsageDescription": "Location is used only to determine whether you are inside the NYU Shanghai Qiantan campus reminder area.",
            "NSLocationAlwaysAndWhenInUseUsageDescription": "If you opt in, location is checked in the background only to decide whether campus-to-dorm bus reminders should be active. Location is not uploaded or stored as a history.",
        }
        def insert_top_level(snippet: str) -> None:
            nonlocal text
            outer_close = text.rfind("</dict>")
            text = text[:outer_close] + snippet + text[outer_close:]

        for key, value in location_strings.items():
            if f"<key>{key}</key>" not in text:
                insert_top_level(f"<key>{key}</key><string>{value}</string>")
        if "<key>UIBackgroundModes</key>" not in text:
            insert_top_level("<key>UIBackgroundModes</key><array><string>location</string></array>")
        elif "<string>location</string>" not in text:
            text = re.sub(r"(<key>UIBackgroundModes</key>\s*<array>)", r"\1<string>location</string>", text, count=1)
        plist.write_text(text)

    delegate = ROOT / "ios/App/App/AppDelegate.swift"
    if delegate.exists():
        text = delegate.read_text()
        import_block = "#if canImport(CapgoBackgroundGeolocationPlugin)\nimport CapgoBackgroundGeolocationPlugin\n#endif\n"
        if "import CapgoBackgroundGeolocationPlugin" not in text:
            text = text.replace("import UIKit\n", "import UIKit\n" + import_block, 1)
        relay_block = "#if canImport(CapgoBackgroundGeolocationPlugin)\n        GeofenceRelay.shared.start()\n        #endif\n"
        if "GeofenceRelay.shared.start()" not in text:
            text = text.replace("return true", relay_block + "        return true", 1)
        delegate.write_text(text)


def patch_android() -> None:
    manifest = ROOT / "android/app/src/main/AndroidManifest.xml"
    if manifest.exists():
        ET.register_namespace("android", "http://schemas.android.com/apk/res/android")
        tree = ET.parse(manifest)
        root = tree.getroot()
        android_name = "{http://schemas.android.com/apk/res/android}name"
        permission = "android.permission.ACCESS_BACKGROUND_LOCATION"
        if not any(node.tag == "uses-permission" and node.get(android_name) == permission for node in root):
            node = ET.Element("uses-permission", {android_name: permission})
            app = root.find("application")
            root.insert(list(root).index(app) if app is not None else len(root), node)
        tree.write(manifest, encoding="utf-8", xml_declaration=True)


if __name__ == "__main__":
    copy_notification_sounds()
    patch_ios()
    patch_android()
