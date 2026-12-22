import QtQuick
import QtQuick.Layouts
import "../tokens"

// Slide-in Native Quick Guide Bar matching v0.7.41 drawer width, glass, scrim & slide timing.
// Trapped explicit controller focus list so D-pad Up/Down + A/Confirm always feels crisp.
Item {
    id: root
    anchors.fill: parent
    visible: open || drawerContainer.opacity > 0.01

    property bool open: false
    property string side: "right" // "right" | "left"
    property int drawerWidth: Theme.guideWidthDefault
    property int focusIndex: 0
    property string versionText: ""
    property string legacyVersion: "0.7.41"
    property string statusMessage: ""

    // Live system status from launcher.py backend
    property int volume: 100
    property bool muted: false
    property bool wifiAvailable: false
    property bool wifiEnabled: false
    property bool bluetoothAvailable: false
    property bool bluetoothEnabled: false
    property bool gameModeEnabled: false
    property bool appRunning: false
    property string runningTitle: ""

    // Update state
    property bool updateBusy: false
    property bool updateAvailable: false
    property string updateButtonLabel: "Check for Updates"

    // Confirmation state for power actions (zero accidental shutdowns)
    property string confirmPowerAction: ""

    // Build flat deterministic list of interactive rows
    readonly property var actionOrder: {
        var list = []
        if (root.appRunning) {
            list.push("resume_app")
            list.push("stop_app")
        }
        list.push("mute")
        list.push("vol_down")
        list.push("vol_up")
        if (root.wifiAvailable) list.push("wifi")
        if (root.bluetoothAvailable) list.push("bluetooth")
        list.push("game_mode")
        list.push("theme_cycle")
        list.push("rescan")
        list.push("update")
        list.push("switch_legacy")
        list.push("diagnostics")
        list.push("logout")
        list.push("reboot")
        list.push("shutdown")
        return list
    }

    readonly property string focusedAction: {
        if (focusIndex >= 0 && focusIndex < actionOrder.length) return actionOrder[focusIndex]
        return ""
    }

    signal closeRequested()
    signal resumeAppRequested()
    signal stopAppRequested()
    signal toggleMuteRequested()
    signal volumeStepRequested(int delta)
    signal toggleWifiRequested()
    signal toggleBluetoothRequested()
    signal toggleGameModeRequested()
    signal cycleThemeRequested()
    signal rescanRequested()
    signal updateRequested()
    signal switchLegacyRequested()
    signal diagnosticsRequested()
    signal powerRequested(string action)

    function handleUp() {
        confirmPowerAction = ""
        if (focusIndex > 0) focusIndex -= 1
    }
    function handleDown() {
        confirmPowerAction = ""
        if (focusIndex < actionOrder.length - 1) focusIndex += 1
    }
    function handleLeft() {
        if (focusedAction === "vol_up" || focusedAction === "vol_down" || focusedAction === "mute") {
            volumeStepRequested(-5)
        }
    }
    function handleRight() {
        if (focusedAction === "vol_up" || focusedAction === "vol_down" || focusedAction === "mute") {
            volumeStepRequested(5)
        }
    }
    function handleConfirm() {
        activate(focusedAction)
    }

    function activate(id) {
        if (id === "resume_app") { resumeAppRequested(); return }
        if (id === "stop_app") { stopAppRequested(); return }
        if (id === "mute") { toggleMuteRequested(); return }
        if (id === "vol_down") { volumeStepRequested(-5); return }
        if (id === "vol_up") { volumeStepRequested(5); return }
        if (id === "wifi") { toggleWifiRequested(); return }
        if (id === "bluetooth") { toggleBluetoothRequested(); return }
        if (id === "game_mode") { toggleGameModeRequested(); return }
        if (id === "theme_cycle") { cycleThemeRequested(); return }
        if (id === "rescan") { rescanRequested(); return }
        if (id === "update") { updateRequested(); return }
        if (id === "switch_legacy") { switchLegacyRequested(); return }
        if (id === "diagnostics") { diagnosticsRequested(); return }
        if (id === "logout" || id === "reboot" || id === "shutdown") {
            if (confirmPowerAction === id) {
                confirmPowerAction = ""
                powerRequested(id)
            } else {
                confirmPowerAction = id
            }
        }
    }

    onOpenChanged: {
        if (open) {
            focusIndex = 0
            confirmPowerAction = ""
        }
    }

    // Dim scrim behind drawer
    Rectangle {
        anchors.fill: parent
        color: Qt.rgba(0, 0, 0, root.open ? 0.52 : 0.0)
        Behavior on color { ColorAnimation { duration: Theme.guideSlideDurationMs } }
        MouseArea {
            anchors.fill: parent
            enabled: root.open
            onClicked: root.closeRequested()
        }
    }

    // Slide-in drawer panel
    Rectangle {
        id: drawerContainer
        width: Math.max(Theme.guideWidthMin, Math.min(Theme.guideWidthMax, root.drawerWidth))
        anchors.top: parent.top
        anchors.bottom: parent.bottom
        x: {
            if (root.side === "left") return root.open ? 0 : -width - 16
            return root.open ? (root.width - width) : (root.width + 16)
        }
        opacity: root.open ? 1.0 : 0.0
        color: Theme.panel
        border.width: 1
        border.color: Theme.glassBorder

        Behavior on x { NumberAnimation { duration: Theme.guideSlideDurationMs; easing.type: Easing.OutCubic } }
        Behavior on opacity { NumberAnimation { duration: 180 } }

        // Prevent clicks inside drawer from closing scrim
        MouseArea { anchors.fill: parent; onClicked: {} }

        Flickable {
            anchors.fill: parent
            anchors.margins: 22
            contentHeight: contentCol.implicitHeight
            clip: true
            boundsBehavior: Flickable.StopAtBounds

            ColumnLayout {
                id: contentCol
                width: parent.width
                spacing: 12

                // Drawer Header
                RowLayout {
                    Layout.fillWidth: true
                    ColumnLayout {
                        spacing: 2
                        Text {
                            text: "Quick Guide Bar"
                            color: Theme.fg
                            font.family: Theme.fontMain
                            font.pixelSize: 22
                            font.weight: Font.Bold
                        }
                        Text {
                            text: "BuildSlateOS Native v" + root.versionText
                            color: Theme.fg2
                            font.family: Theme.fontMain
                            font.pixelSize: 12
                            font.weight: Theme.fontWeight
                        }
                    }
                    Item { Layout.fillWidth: true }
                    Rectangle {
                        implicitWidth: 64
                        implicitHeight: 32
                        radius: 9
                        color: Theme.glass
                        border.width: 1
                        border.color: Theme.glassBorder
                        Text {
                            anchors.centerIn: parent
                            text: "Close"
                            color: Theme.fg2
                            font.family: Theme.fontMain
                            font.pixelSize: 12
                            font.weight: Theme.fontWeight
                        }
                        MouseArea {
                            anchors.fill: parent
                            onClicked: root.closeRequested()
                        }
                    }
                }

                Rectangle { Layout.fillWidth: true; height: 1; color: Theme.glassBorder }

                // Currently running game/app block (only when active)
                ColumnLayout {
                    visible: root.appRunning
                    Layout.fillWidth: true
                    spacing: 8

                    Text {
                        text: "NOW RUNNING"
                        color: Theme.statusPass
                        font.family: Theme.fontMain
                        font.pixelSize: 11
                        font.weight: Font.Bold
                        font.letterSpacing: 1.0
                    }
                    Text {
                        text: root.runningTitle || "Active Application"
                        color: Theme.fg
                        font.family: Theme.fontMain
                        font.pixelSize: 16
                        font.weight: Font.Bold
                        elide: Text.ElideRight
                        Layout.fillWidth: true
                    }
                    RowLayout {
                        Layout.fillWidth: true
                        spacing: 8
                        GuideRowButton {
                            Layout.fillWidth: true
                            label: "Return"
                            accent: true
                            focused: root.focusedAction === "resume_app"
                            onClicked: root.activate("resume_app")
                        }
                        GuideRowButton {
                            Layout.fillWidth: true
                            label: "Force Stop"
                            danger: true
                            focused: root.focusedAction === "stop_app"
                            onClicked: root.activate("stop_app")
                        }
                    }
                    Rectangle { Layout.fillWidth: true; height: 1; color: Theme.glassBorder }
                }

                // Quick Controls & Audio section
                Text {
                    text: "QUICK CONTROLS"
                    color: Theme.fg2
                    font.family: Theme.fontMain
                    font.pixelSize: 11
                    font.weight: Font.Bold
                    font.letterSpacing: 1.0
                }

                // Volume row + visual bar
                ColumnLayout {
                    Layout.fillWidth: true
                    spacing: 6
                    RowLayout {
                        Layout.fillWidth: true
                        Text {
                            text: "Volume"
                            color: Theme.fg
                            font.family: Theme.fontMain
                            font.pixelSize: 14
                            font.weight: Theme.fontWeight
                        }
                        Item { Layout.fillWidth: true }
                        Text {
                            text: root.muted ? "Muted" : (root.volume + "%")
                            color: root.muted ? Theme.statusWarn : Theme.accent
                            font.family: Theme.fontMain
                            font.pixelSize: 14
                            font.weight: Font.Bold
                        }
                    }
                    Rectangle {
                        Layout.fillWidth: true
                        height: 8
                        radius: 4
                        color: Theme.glass
                        Rectangle {
                            height: parent.height
                            width: parent.width * Math.max(0, Math.min(1, root.volume / 100.0))
                            radius: 4
                            color: root.muted ? Theme.statusWarn : Theme.accent
                        }
                    }
                    RowLayout {
                        Layout.fillWidth: true
                        spacing: 8
                        GuideRowButton {
                            Layout.fillWidth: true
                            label: root.muted ? "Unmute" : "Mute"
                            activeState: root.muted
                            focused: root.focusedAction === "mute"
                            onClicked: root.activate("mute")
                        }
                        GuideRowButton {
                            implicitWidth: 68
                            label: "− 5%"
                            focused: root.focusedAction === "vol_down"
                            onClicked: root.activate("vol_down")
                        }
                        GuideRowButton {
                            implicitWidth: 68
                            label: "+ 5%"
                            focused: root.focusedAction === "vol_up"
                            onClicked: root.activate("vol_up")
                        }
                    }
                }

                GuideRowButton {
                    visible: root.wifiAvailable
                    Layout.fillWidth: true
                    label: "Wi-Fi"
                    valueText: root.wifiEnabled ? "On" : "Off"
                    activeState: root.wifiEnabled
                    focused: root.focusedAction === "wifi"
                    onClicked: root.activate("wifi")
                }

                GuideRowButton {
                    visible: root.bluetoothAvailable
                    Layout.fillWidth: true
                    label: "Bluetooth"
                    valueText: root.bluetoothEnabled ? "On" : "Off"
                    activeState: root.bluetoothEnabled
                    focused: root.focusedAction === "bluetooth"
                    onClicked: root.activate("bluetooth")
                }

                GuideRowButton {
                    Layout.fillWidth: true
                    label: "GameMode"
                    valueText: root.gameModeEnabled ? "Active" : "Off"
                    activeState: root.gameModeEnabled
                    focused: root.focusedAction === "game_mode"
                    onClicked: root.activate("game_mode")
                }

                GuideRowButton {
                    Layout.fillWidth: true
                    label: "Theme"
                    valueText: Theme.themeName.charAt(0).toUpperCase() + Theme.themeName.slice(1)
                    focused: root.focusedAction === "theme_cycle"
                    onClicked: root.activate("theme_cycle")
                }

                GuideRowButton {
                    Layout.fillWidth: true
                    label: "Rescan Library"
                    focused: root.focusedAction === "rescan"
                    onClicked: root.activate("rescan")
                }

                Rectangle { Layout.fillWidth: true; height: 1; color: Theme.glassBorder }

                // Updates & Version Switch
                Text {
                    text: "UPDATES & VERSION"
                    color: Theme.fg2
                    font.family: Theme.fontMain
                    font.pixelSize: 11
                    font.weight: Font.Bold
                    font.letterSpacing: 1.0
                }

                GuideRowButton {
                    Layout.fillWidth: true
                    label: root.updateButtonLabel
                    accent: root.updateAvailable
                    focused: root.focusedAction === "update"
                    onClicked: root.activate("update")
                }

                GuideRowButton {
                    Layout.fillWidth: true
                    label: "Switch Back to Old Version (v" + root.legacyVersion + ")"
                    focused: root.focusedAction === "switch_legacy"
                    onClicked: root.activate("switch_legacy")
                }

                GuideRowButton {
                    Layout.fillWidth: true
                    label: "System Diagnostics"
                    valueText: "Optional"
                    focused: root.focusedAction === "diagnostics"
                    onClicked: root.activate("diagnostics")
                }

                Text {
                    visible: root.statusMessage.length > 0
                    text: root.statusMessage
                    color: Theme.accent
                    font.family: Theme.fontMain
                    font.pixelSize: 12
                    wrapMode: Text.WordWrap
                    Layout.fillWidth: true
                }

                Rectangle { Layout.fillWidth: true; height: 1; color: Theme.glassBorder }

                // Power actions with inline double-press confirmation
                Text {
                    text: "POWER & SESSION"
                    color: Theme.fg2
                    font.family: Theme.fontMain
                    font.pixelSize: 11
                    font.weight: Font.Bold
                    font.letterSpacing: 1.0
                }

                GuideRowButton {
                    Layout.fillWidth: true
                    label: root.confirmPowerAction === "logout" ? "Confirm Log Out?" : "Log Out"
                    danger: root.confirmPowerAction === "logout"
                    focused: root.focusedAction === "logout"
                    onClicked: root.activate("logout")
                }
                GuideRowButton {
                    Layout.fillWidth: true
                    label: root.confirmPowerAction === "reboot" ? "Confirm Reboot?" : "Reboot"
                    danger: root.confirmPowerAction === "reboot"
                    focused: root.focusedAction === "reboot"
                    onClicked: root.activate("reboot")
                }
                GuideRowButton {
                    Layout.fillWidth: true
                    label: root.confirmPowerAction === "shutdown" ? "Confirm Shut Down?" : "Shut Down"
                    danger: root.confirmPowerAction === "shutdown"
                    focused: root.focusedAction === "shutdown"
                    onClicked: root.activate("shutdown")
                }

                Text {
                    text: "Up/Down: Navigate · A: Select · B: Close"
                    color: Theme.fg2
                    font.family: Theme.fontMain
                    font.pixelSize: 11
                    Layout.topMargin: 6
                    Layout.alignment: Qt.AlignHCenter
                }
            }
        }
    }

    // Inline reusable row button matching v0.7.41 Guide Drawer styling
    component GuideRowButton: Rectangle {
        property string label: ""
        property string valueText: ""
        property bool focused: false
        property bool accent: false
        property bool danger: false
        property bool activeState: false
        signal clicked()

        implicitHeight: 42
        radius: 10
        color: {
            if (focused) return Theme.panelSolid
            if (danger) return Qt.rgba(Theme.statusFail.r, Theme.statusFail.g, Theme.statusFail.b, 0.16)
            if (accent || activeState) return Qt.rgba(Theme.accent.r, Theme.accent.g, Theme.accent.b, 0.16)
            return Theme.glass
        }
        border.width: focused ? Theme.focusBorderWidth : 1
        border.color: {
            if (focused) return danger ? Theme.statusFail : Theme.focusBorderColor
            if (danger) return Qt.rgba(Theme.statusFail.r, Theme.statusFail.g, Theme.statusFail.b, 0.5)
            if (accent || activeState) return Theme.accent
            return Theme.glassBorder
        }
        scale: focused ? 1.02 : 1.0
        Behavior on scale { NumberAnimation { duration: 120 } }

        RowLayout {
            anchors.fill: parent
            anchors.leftMargin: 13
            anchors.rightMargin: 13
            spacing: 8

            Text {
                text: label
                color: danger ? Theme.statusFail : (accent ? Theme.accent : Theme.fg)
                font.family: Theme.fontMain
                font.pixelSize: 14
                font.weight: Theme.fontWeight
                elide: Text.ElideRight
                Layout.fillWidth: true
            }
            Text {
                visible: valueText.length > 0
                text: valueText
                color: activeState ? Theme.accent : Theme.fg2
                font.family: Theme.fontMain
                font.pixelSize: 12
                font.weight: Font.Bold
            }
        }

        MouseArea {
            anchors.fill: parent
            onClicked: parent.clicked()
        }
    }
}
