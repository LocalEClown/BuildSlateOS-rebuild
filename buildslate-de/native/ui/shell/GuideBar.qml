import QtQuick
import QtQuick.Layouts
import tokens 1.0

// Exact 1:1 port of Web UI .guide-drawer (Quick Controls 4x4 grid, 3 Audio Sliders, System Telemetry, Tasks, Alerts)
Item {
    id: drawerRoot
    property bool open: false
    property string side: "right" // "right" | "left"
    property int drawerWidth: 420
    property int activeTab: 0 // 0=Controls, 1=System, 2=Tasks, 3=Alerts
    property int focusedIndex: 0
    property real uiScale: 1.0

    property bool appRunning: false
    property string runningTitle: ""
    property var runningTasks: []
    property var alertsList: []
    property var perfMetrics: ({})
    property int volume: 100
    property int musicVolume: 35
    property int sfxVolume: 55
    property bool muted: false
    property bool micMuted: false
    property bool wifiEnabled: false
    property bool bluetoothEnabled: false
    property bool gameModeEnabled: false
    property bool nightLightEnabled: false
    property bool stayAwakeEnabled: false
    property bool airplaneEnabled: false
    property bool dndEnabled: false
    property bool musicEnabled: true
    property bool fpsHudEnabled: false
    property string themeName: "dark"
    property string updateButtonLabel: "Check for Updates"
    property bool updateAvailable: false
    property string versionText: "0.9.12"

    signal closeRequested()
    signal openPowerRequested()
    signal openSettingsRequested()
    signal openDiagnosticsRequested()
    signal returnHomeRequested()
    signal toggleMuteRequested()
    signal setVolumeRequested(int vol)
    signal stepVolumeRequested(int delta)
    signal setMusicVolumeRequested(int vol)
    signal setSfxVolumeRequested(int vol)
    signal setDrawerWidthRequested(int px)
    signal quickActionRequested(string action, var payload)
    signal toggleWifiRequested()
    signal toggleBluetoothRequested()
    signal toggleGameModeRequested()
    signal toggleFpsHudRequested()
    signal toggleMusicRequested()
    signal cycleHudPosRequested()
    signal cycleThemeRequested()
    signal rescanLibraryRequested()
    signal checkOrInstallUpdateRequested()
    signal switchLegacyRequested()
    signal focusTaskRequested(string itemId, string title, int pid)
    signal terminateTaskRequested(string itemId, string title, int pid)
    signal clearAlertsRequested()
    signal sfxMove()
    signal sfxConfirm()

    readonly property int panelW: Math.max(360, Math.min(Math.round(parent.width * 0.44), Math.round(Math.max(410, drawerWidth) * uiScale)))
    readonly property var tabLabels: ["Controls", "System", "Tasks", "Alerts"]

    // Full 4x4 Web UI Quick Controls Grid (16 tiles)
    readonly property var quickTiles: [
        { id: "mute", label: "Mute All", sub: muted ? "Muted" : "Audio On", icon: muted ? "volume_mute" : "volume", active: muted },
        { id: "mic_mute", label: "Mic Mute", sub: micMuted ? "Muted" : "Live", icon: micMuted ? "mic_mute" : "mic", active: micMuted },
        { id: "fps_hud", label: "FPS Overlay", sub: fpsHudEnabled ? "On" : "Off", icon: "hud", active: fpsHudEnabled },
        { id: "game_mode", label: "Game Mode", sub: gameModeEnabled ? "Active" : "Off", icon: "controller", active: gameModeEnabled },
        { id: "night_light", label: "Night Light", sub: nightLightEnabled ? "Warm" : "Off", icon: "night_light", active: nightLightEnabled },
        { id: "stay_awake", label: "Stay Awake", sub: stayAwakeEnabled ? "Awake" : "Normal", icon: "stay_awake", active: stayAwakeEnabled },
        { id: "wifi", label: "Wi-Fi", sub: wifiEnabled ? "On" : "Off", icon: "wifi", active: wifiEnabled },
        { id: "bluetooth", label: "Bluetooth", sub: bluetoothEnabled ? "On" : "Off", icon: "bluetooth", active: bluetoothEnabled },
        { id: "airplane", label: "Airplane", sub: airplaneEnabled ? "On" : "Off", icon: "airplane", active: airplaneEnabled },
        { id: "dnd", label: "Do Not Disturb", sub: dndEnabled ? "Silenced" : "Off", icon: "dnd", active: dndEnabled },
        { id: "bright_down", label: "Bright -", sub: "-10%", icon: "brightness_down", active: false },
        { id: "bright_up", label: "Bright +", sub: "+10%", icon: "brightness_up", active: false },
        { id: "music", label: "Theme Music", sub: musicEnabled ? "On" : "Off", icon: "music", active: musicEnabled },
        { id: "sysmon", label: "Sys Monitor", sub: "Tool", icon: "sysmon", active: false },
        { id: "terminal", label: "Console", sub: "Tool", icon: "terminal", active: false },
        { id: "files", label: "Files", sub: "Dolphin", icon: "folder", active: false }
    ]

    function currentTabItemCount() {
        if (activeTab === 0) return quickTiles.length + 6 // 16 tiles + 3 audio sliders + Settings + Return Home + Switch Web
        if (activeTab === 1) return 5 // HUD toggle, HUD pos, Updates, Diagnostics, Switch Web
        if (activeTab === 2) return Math.max(1, (runningTasks ? runningTasks.length : 0) * 2)
        return 1
    }

    function moveTab(delta) {
        var next = (activeTab + delta + tabLabels.length) % tabLabels.length
        activeTab = next
        focusedIndex = 0
        sfxMove()
    }

    function moveFocus(delta) {
        var total = currentTabItemCount()
        if (total <= 0) return
        focusedIndex = (focusedIndex + delta + total) % total
        sfxMove()
    }

    function adjustHorizontal(delta) {
        if (activeTab === 0) {
            if (focusedIndex < quickTiles.length) {
                var col = focusedIndex % 4
                var row = Math.floor(focusedIndex / 4)
                var nextCol = Math.max(0, Math.min(3, col + delta))
                var cand = row * 4 + nextCol
                if (cand < quickTiles.length) {
                    focusedIndex = cand
                    sfxMove()
                }
                return
            }
            if (focusedIndex === quickTiles.length) {
                stepVolumeRequested(delta * 5)
                sfxMove()
                return
            }
            if (focusedIndex === quickTiles.length + 1) {
                setMusicVolumeRequested(Math.max(0, Math.min(100, musicVolume + delta * 5)))
                sfxMove()
                return
            }
            if (focusedIndex === quickTiles.length + 2) {
                setSfxVolumeRequested(Math.max(0, Math.min(100, sfxVolume + delta * 5)))
                sfxMove()
                return
            }
        }
        if (activeTab === 1 && focusedIndex === 1) {
            cycleHudPosRequested()
            sfxMove()
            return
        }
        moveTab(delta)
    }

    function triggerFocused() {
        sfxConfirm()
        if (activeTab === 0) {
            if (focusedIndex < quickTiles.length) {
                triggerQuickTile(quickTiles[focusedIndex].id)
                return
            }
            var extra = focusedIndex - quickTiles.length
            if (extra === 0) toggleMuteRequested()
            else if (extra === 1) toggleMusicRequested()
            else if (extra === 2) setSfxVolumeRequested(sfxVolume > 0 ? 0 : 55)
            else if (extra === 3) openSettingsRequested()
            else if (extra === 4) returnHomeRequested()
            else if (extra === 5) switchLegacyRequested()
            return
        }
        if (activeTab === 1) {
            if (focusedIndex === 0) toggleFpsHudRequested()
            else if (focusedIndex === 1) cycleHudPosRequested()
            else if (focusedIndex === 2) checkOrInstallUpdateRequested()
            else if (focusedIndex === 3) openDiagnosticsRequested()
            else if (focusedIndex === 4) switchLegacyRequested()
            return
        }
        if (activeTab === 2 && runningTasks && runningTasks.length > 0) {
            var taskIdx = Math.floor(focusedIndex / 2)
            var isStop = (focusedIndex % 2) === 1
            if (taskIdx < runningTasks.length) {
                var t = runningTasks[taskIdx]
                if (isStop) terminateTaskRequested(String(t.id || ""), String(t.title || ""), Number(t.pid || 0))
                else focusTaskRequested(String(t.id || ""), String(t.title || ""), Number(t.pid || 0))
            }
            return
        }
        if (activeTab === 3) {
            clearAlertsRequested()
        }
    }

    function triggerQuickTile(tid) {
        if (tid === "mute") toggleMuteRequested()
        else if (tid === "mic_mute") quickActionRequested("toggle_mic_mute", ({}))
        else if (tid === "fps_hud") toggleFpsHudRequested()
        else if (tid === "game_mode") toggleGameModeRequested()
        else if (tid === "night_light") quickActionRequested("toggle_night_light", ({}))
        else if (tid === "stay_awake") quickActionRequested("toggle_stay_awake", ({}))
        else if (tid === "wifi") toggleWifiRequested()
        else if (tid === "bluetooth") toggleBluetoothRequested()
        else if (tid === "airplane") quickActionRequested("toggle_airplane_mode", ({}))
        else if (tid === "dnd") quickActionRequested("toggle_dnd", ({}))
        else if (tid === "bright_down") quickActionRequested("brightness_down", ({}))
        else if (tid === "bright_up") quickActionRequested("brightness_up", ({}))
        else if (tid === "music") toggleMusicRequested()
        else if (tid === "sysmon") { quickActionRequested("launch_tool", { tool: "sysmon" }); closeRequested() }
        else if (tid === "terminal") { quickActionRequested("launch_tool", { tool: "terminal" }); closeRequested() }
        else if (tid === "files") { quickActionRequested("launch_tool", { tool: "dolphin" }); closeRequested() }
    }

    anchors.fill: parent
    visible: open || panel.opacity > 0.01
    z: 80

    // Dim backdrop
    Rectangle {
        anchors.fill: parent
        color: Qt.rgba(0, 0, 0, drawerRoot.open ? 0.48 : 0.0)
        Behavior on color { ColorAnimation { duration: 220 } }

        MouseArea {
            anchors.fill: parent
            enabled: drawerRoot.open
            onClicked: drawerRoot.closeRequested()
        }
    }

    // Drawer panel
    Rectangle {
        id: panel
        width: drawerRoot.panelW
        height: parent.height
        x: drawerRoot.side === "left"
           ? (drawerRoot.open ? 0 : -width - 12)
           : (drawerRoot.open ? (parent.width - width) : (parent.width + 12))
        opacity: drawerRoot.open ? 1.0 : 0.0
        color: Theme.panel
        clip: true

        Behavior on x { NumberAnimation { duration: 240; easing.type: Easing.OutCubic } }
        Behavior on opacity { NumberAnimation { duration: 180 } }

        MouseArea { anchors.fill: parent }

        // Glowing 2px inner edge border matching .guide-drawer
        Rectangle {
            width: 2
            height: parent.height
            x: drawerRoot.side === "left" ? (parent.width - 2) : 0
            color: Theme.guideEdgeColor
            z: 20
        }

        ColumnLayout {
            anchors.fill: parent
            spacing: 0

            // Header (.guide-head)
            Rectangle {
                Layout.fillWidth: true
                Layout.preferredHeight: Math.round(90 * drawerRoot.uiScale)
                color: Theme.panelSolid

                Rectangle {
                    anchors.fill: parent
                    gradient: Gradient {
                        orientation: Gradient.Horizontal
                        GradientStop { position: 0.0; color: Theme.withAlpha(Theme.accent, 0.14) }
                        GradientStop { position: 1.0; color: Theme.withAlpha(Theme.accent2, 0.20) }
                    }
                }

                Rectangle {
                    anchors.bottom: parent.bottom
                    anchors.left: parent.left
                    anchors.right: parent.right
                    height: 1
                    color: Theme.mixColor(Theme.accent2, Theme.glassBorder, 0.30, 0.8)
                }

                RowLayout {
                    anchors.fill: parent
                    anchors.leftMargin: Math.round(18 * drawerRoot.uiScale)
                    anchors.rightMargin: Math.round(18 * drawerRoot.uiScale)
                    anchors.topMargin: Math.round(12 * drawerRoot.uiScale)
                    anchors.bottomMargin: Math.round(10 * drawerRoot.uiScale)
                    spacing: Math.round(10 * drawerRoot.uiScale)

                    Image {
                        Layout.preferredWidth: Math.round(30 * drawerRoot.uiScale)
                        Layout.preferredHeight: Math.round(30 * drawerRoot.uiScale)
                        source: "../assets/icon.svg"
                        fillMode: Image.PreserveAspectFit
                        smooth: true
                    }

                    ColumnLayout {
                        Layout.fillWidth: true
                        spacing: Math.round(2 * drawerRoot.uiScale)

                        Text {
                            text: "Quick Guide Bar"
                            color: Theme.fg
                            font.family: Theme.fontFamily
                            font.pixelSize: Math.round(19 * drawerRoot.uiScale)
                            font.weight: Font.Bold
                        }

                        Text {
                            Layout.fillWidth: true
                            text: "Quick toggles, audio, system & tasks"
                            color: Theme.fg2
                            font.family: Theme.fontFamily
                            font.pixelSize: Math.round(11.5 * drawerRoot.uiScale)
                            elide: Text.ElideRight
                        }
                    }

                    // Power button (red-tinted)
                    Rectangle {
                        Layout.preferredWidth: Math.round(64 * drawerRoot.uiScale)
                        Layout.preferredHeight: Math.round(34 * drawerRoot.uiScale)
                        radius: Math.round(10 * drawerRoot.uiScale)
                        color: pwrMa.containsMouse ? Qt.rgba(239/255, 68/255, 68/255, 0.28) : Qt.rgba(239/255, 68/255, 68/255, 0.14)
                        border.width: 1
                        border.color: Qt.rgba(248/255, 113/255, 113/255, 0.45)

                        Text {
                            anchors.centerIn: parent
                            text: "Power"
                            color: Theme.isLight ? "#dc2626" : "#fecaca"
                            font.family: Theme.fontFamily
                            font.pixelSize: Math.round(12 * drawerRoot.uiScale)
                            font.weight: Font.DemiBold
                        }

                        MouseArea {
                            id: pwrMa
                            anchors.fill: parent
                            hoverEnabled: true
                            cursorShape: Qt.PointingHandCursor
                            onClicked: drawerRoot.openPowerRequested()
                        }
                    }

                    // Close (B) button
                    Rectangle {
                        Layout.preferredWidth: Math.round(72 * drawerRoot.uiScale)
                        Layout.preferredHeight: Math.round(34 * drawerRoot.uiScale)
                        radius: Math.round(10 * drawerRoot.uiScale)
                        color: closeMa.containsMouse ? Theme.glassHover : Theme.glass
                        border.width: 1
                        border.color: Theme.glassBorder

                        Text {
                            anchors.centerIn: parent
                            text: "Close (B)"
                            color: Theme.fg
                            font.family: Theme.fontFamily
                            font.pixelSize: Math.round(12 * drawerRoot.uiScale)
                            font.weight: Font.DemiBold
                        }

                        MouseArea {
                            id: closeMa
                            anchors.fill: parent
                            hoverEnabled: true
                            cursorShape: Qt.PointingHandCursor
                            onClicked: drawerRoot.closeRequested()
                        }
                    }
                }
            }

            // 4-Tab Bar (Controls | System | Tasks | Alerts)
            Item {
                Layout.fillWidth: true
                Layout.preferredHeight: Math.round(54 * drawerRoot.uiScale)

                RowLayout {
                    anchors.fill: parent
                    anchors.leftMargin: Math.round(18 * drawerRoot.uiScale)
                    anchors.rightMargin: Math.round(18 * drawerRoot.uiScale)
                    anchors.topMargin: Math.round(10 * drawerRoot.uiScale)
                    anchors.bottomMargin: Math.round(10 * drawerRoot.uiScale)
                    spacing: Math.round(6 * drawerRoot.uiScale)

                    Repeater {
                        model: drawerRoot.tabLabels
                        delegate: Rectangle {
                            required property string modelData
                            required property int index
                            readonly property bool isTabActive: drawerRoot.activeTab === index

                            Layout.fillWidth: true
                            Layout.fillHeight: true
                            radius: Math.round(10 * drawerRoot.uiScale)
                            color: isTabActive ? Theme.accent : Qt.rgba(1, 1, 1, Theme.isLight ? 0.06 : 0.05)
                            border.width: isTabActive ? 0 : 1
                            border.color: Theme.glassBorder
                            gradient: isTabActive ? activeTabGrad : null

                            Gradient {
                                id: activeTabGrad
                                orientation: Gradient.Horizontal
                                GradientStop { position: 0.0; color: "#8be7ff" }
                                GradientStop { position: 1.0; color: Theme.accent2 }
                            }

                            Text {
                                anchors.centerIn: parent
                                text: modelData
                                color: isTabActive ? Theme.accentText : Theme.fg2
                                font.family: Theme.fontFamily
                                font.pixelSize: Math.round(13 * drawerRoot.uiScale)
                                font.weight: isTabActive ? Font.Bold : Font.DemiBold
                            }

                            MouseArea {
                                anchors.fill: parent
                                cursorShape: Qt.PointingHandCursor
                                onClicked: {
                                    drawerRoot.activeTab = index
                                    drawerRoot.focusedIndex = 0
                                    drawerRoot.sfxMove()
                                }
                            }
                        }
                    }
                }
            }

            // Tab Body Scrollable Container
            Flickable {
                Layout.fillWidth: true
                Layout.fillHeight: true
                contentWidth: width
                contentHeight: bodyColumn.implicitHeight + Math.round(28 * drawerRoot.uiScale)
                clip: true
                boundsBehavior: Flickable.StopAtBounds

                ColumnLayout {
                    id: bodyColumn
                    width: parent.width - Math.round(36 * drawerRoot.uiScale)
                    x: Math.round(18 * drawerRoot.uiScale)
                    y: Math.round(6 * drawerRoot.uiScale)
                    spacing: Math.round(14 * drawerRoot.uiScale)

                    // ================= TAB 0: CONTROLS =================
                    ColumnLayout {
                        visible: drawerRoot.activeTab === 0
                        Layout.fillWidth: true
                        spacing: Math.round(12 * drawerRoot.uiScale)

                        Text {
                            text: "QUICK CONTROLS"
                            color: Theme.fg2
                            font.family: Theme.fontFamily
                            font.pixelSize: Math.round(11 * drawerRoot.uiScale)
                            font.weight: Font.Bold
                            font.letterSpacing: 1.1
                        }

                        // 4x4 Quick Controls Grid (.guide-quick-grid)
                        GridLayout {
                            Layout.fillWidth: true
                            columns: 4
                            columnSpacing: Math.round(7 * drawerRoot.uiScale)
                            rowSpacing: Math.round(7 * drawerRoot.uiScale)

                            Repeater {
                                model: drawerRoot.quickTiles
                                delegate: Item {
                                    id: tileWrap
                                    required property var modelData
                                    required property int index
                                    readonly property bool isTileFocused: drawerRoot.activeTab === 0 && drawerRoot.focusedIndex === index
                                    readonly property bool isTileActive: Boolean(modelData.active)

                                    Layout.fillWidth: true
                                    Layout.preferredHeight: Math.round(72 * drawerRoot.uiScale)
                                    scale: isTileFocused ? 1.045 : 1.0
                                    Behavior on scale { NumberAnimation { duration: 130; easing.type: Easing.OutCubic } }

                                    Rectangle {
                                        anchors.fill: parent
                                        radius: Math.round(12 * drawerRoot.uiScale)
                                        color: tileWrap.isTileActive ? Theme.accent : Qt.rgba(1, 1, 1, Theme.isLight ? 0.08 : 0.055)
                                        border.width: tileWrap.isTileFocused ? 2 : 1
                                        border.color: tileWrap.isTileFocused
                                                      ? Theme.focusKeyRing
                                                      : (tileWrap.isTileActive ? "transparent" : Theme.glassBorder)
                                        gradient: tileWrap.isTileActive ? activeTileGrad : null

                                        Gradient {
                                            id: activeTileGrad
                                            orientation: Gradient.Horizontal
                                            GradientStop { position: 0.0; color: "#8be7ff" }
                                            GradientStop { position: 1.0; color: Theme.accent2 }
                                        }

                                        Column {
                                            anchors.centerIn: parent
                                            width: parent.width - Math.round(8 * drawerRoot.uiScale)
                                            spacing: Math.round(3 * drawerRoot.uiScale)

                                            VectorIcon {
                                                anchors.horizontalCenter: parent.horizontalCenter
                                                width: Math.round(19 * drawerRoot.uiScale)
                                                height: width
                                                iconName: String(tileWrap.modelData.icon || "settings")
                                                color: tileWrap.isTileActive ? Theme.accentText : Theme.fg
                                            }

                                            Text {
                                                width: parent.width
                                                horizontalAlignment: Text.AlignHCenter
                                                text: String(tileWrap.modelData.label || "")
                                                color: tileWrap.isTileActive ? Theme.accentText : Theme.fg
                                                font.family: Theme.fontFamily
                                                font.pixelSize: Math.round(10 * drawerRoot.uiScale)
                                                font.weight: tileWrap.isTileActive ? Font.Bold : Font.DemiBold
                                                elide: Text.ElideRight
                                            }

                                            Text {
                                                width: parent.width
                                                horizontalAlignment: Text.AlignHCenter
                                                text: String(tileWrap.modelData.sub || "")
                                                color: tileWrap.isTileActive ? Qt.rgba(9/255, 12/255, 18/255, 0.72) : Theme.fg2
                                                font.family: Theme.fontFamily
                                                font.pixelSize: Math.round(9 * drawerRoot.uiScale)
                                                font.weight: Font.Medium
                                                elide: Text.ElideRight
                                            }
                                        }

                                        MouseArea {
                                            anchors.fill: parent
                                            cursorShape: Qt.PointingHandCursor
                                            onClicked: {
                                                drawerRoot.focusedIndex = tileWrap.index
                                                drawerRoot.sfxConfirm()
                                                drawerRoot.triggerQuickTile(tileWrap.modelData.id)
                                            }
                                        }
                                    }
                                }
                            }
                        }

                        // SYSTEM VOLUME & AUDIO (3 Sliders matching Web UI 1:1)
                        Text {
                            text: "SYSTEM VOLUME & AUDIO"
                            color: Theme.fg2
                            font.family: Theme.fontFamily
                            font.pixelSize: Math.round(11 * drawerRoot.uiScale)
                            font.weight: Font.Bold
                            font.letterSpacing: 1.1
                        }

                        Repeater {
                            model: [
                                { idx: 0, title: drawerRoot.muted ? "Master System Volume (Muted)" : "Master System Volume", val: drawerRoot.volume },
                                { idx: 1, title: "Launcher Music Volume", val: drawerRoot.musicVolume },
                                { idx: 2, title: "Launcher SFX Volume", val: drawerRoot.sfxVolume }
                            ]
                            delegate: Rectangle {
                                id: sliderCard
                                required property var modelData
                                readonly property bool isFoc: drawerRoot.activeTab === 0 && drawerRoot.focusedIndex === (drawerRoot.quickTiles.length + modelData.idx)
                                Layout.fillWidth: true
                                Layout.preferredHeight: Math.round(58 * drawerRoot.uiScale)
                                radius: Math.round(12 * drawerRoot.uiScale)
                                color: Qt.rgba(1, 1, 1, Theme.isLight ? 0.06 : 0.045)
                                border.width: isFoc ? 2 : 1
                                border.color: isFoc ? Theme.focusKeyRing : Theme.glassBorder

                                ColumnLayout {
                                    anchors.fill: parent
                                    anchors.leftMargin: Math.round(12 * drawerRoot.uiScale)
                                    anchors.rightMargin: Math.round(12 * drawerRoot.uiScale)
                                    anchors.topMargin: Math.round(8 * drawerRoot.uiScale)
                                    anchors.bottomMargin: Math.round(8 * drawerRoot.uiScale)
                                    spacing: Math.round(5 * drawerRoot.uiScale)

                                    RowLayout {
                                        Layout.fillWidth: true
                                        Text {
                                            text: sliderCard.modelData.title
                                            color: Theme.fg
                                            font.family: Theme.fontFamily
                                            font.pixelSize: Math.round(12 * drawerRoot.uiScale)
                                            font.weight: Font.DemiBold
                                        }
                                        Item { Layout.fillWidth: true }
                                        Text {
                                            text: sliderCard.modelData.val + "%"
                                            color: Theme.accent
                                            font.family: Theme.fontFamily
                                            font.pixelSize: Math.round(12 * drawerRoot.uiScale)
                                            font.weight: Font.Bold
                                        }
                                    }

                                    Item {
                                        Layout.fillWidth: true
                                        Layout.preferredHeight: Math.round(16 * drawerRoot.uiScale)

                                        Rectangle {
                                            anchors.verticalCenter: parent.verticalCenter
                                            width: parent.width
                                            height: Math.round(6 * drawerRoot.uiScale)
                                            radius: height / 2
                                            color: Qt.rgba(0, 0, 0, 0.35)
                                            border.width: 1
                                            border.color: Theme.glassBorder

                                            Rectangle {
                                                width: Math.max(height, parent.width * Math.max(0, Math.min(100, sliderCard.modelData.val)) / 100.0)
                                                height: parent.height
                                                radius: height / 2
                                                gradient: Gradient {
                                                    orientation: Gradient.Horizontal
                                                    GradientStop { position: 0.0; color: "#8be7ff" }
                                                    GradientStop { position: 1.0; color: Theme.accent2 }
                                                }
                                            }
                                        }

                                        MouseArea {
                                            anchors.fill: parent
                                            cursorShape: Qt.PointingHandCursor
                                            function applyX(mx) {
                                                var pct = Math.max(0, Math.min(100, Math.round((mx / Math.max(1, width)) * 100)))
                                                if (sliderCard.modelData.idx === 0) drawerRoot.setVolumeRequested(pct)
                                                else if (sliderCard.modelData.idx === 1) drawerRoot.setMusicVolumeRequested(pct)
                                                else drawerRoot.setSfxVolumeRequested(pct)
                                            }
                                            onPressed: function(mouse) { applyX(mouse.x) }
                                            onPositionChanged: function(mouse) { if (pressed) applyX(mouse.x) }
                                        }
                                    }
                                }
                            }
                        }

                        // LAUNCHER NAVIGATION
                        Text {
                            text: "LAUNCHER NAVIGATION"
                            color: Theme.fg2
                            font.family: Theme.fontFamily
                            font.pixelSize: Math.round(11 * drawerRoot.uiScale)
                            font.weight: Font.Bold
                            font.letterSpacing: 1.1
                        }

                        Rectangle {
                            readonly property bool isBtnFocused: drawerRoot.activeTab === 0 && drawerRoot.focusedIndex === drawerRoot.quickTiles.length + 3
                            Layout.fillWidth: true
                            Layout.preferredHeight: Math.round(44 * drawerRoot.uiScale)
                            radius: Math.round(12 * drawerRoot.uiScale)
                            color: Theme.glass
                            border.width: isBtnFocused ? 2 : 1
                            border.color: isBtnFocused ? Theme.focusKeyRing : Theme.glassBorder

                            Text {
                                anchors.centerIn: parent
                                text: "Open Launcher Settings"
                                color: Theme.fg
                                font.family: Theme.fontFamily
                                font.pixelSize: Math.round(13.5 * drawerRoot.uiScale)
                                font.weight: Font.DemiBold
                            }

                            MouseArea {
                                anchors.fill: parent
                                cursorShape: Qt.PointingHandCursor
                                onClicked: drawerRoot.openSettingsRequested()
                            }
                        }

                        Rectangle {
                            readonly property bool isBtnFocused: drawerRoot.activeTab === 0 && drawerRoot.focusedIndex === drawerRoot.quickTiles.length + 4
                            Layout.fillWidth: true
                            Layout.preferredHeight: Math.round(44 * drawerRoot.uiScale)
                            radius: Math.round(12 * drawerRoot.uiScale)
                            border.width: isBtnFocused ? 2 : 0
                            border.color: Theme.fg
                            gradient: Gradient {
                                orientation: Gradient.Horizontal
                                GradientStop { position: 0.0; color: "#8be7ff" }
                                GradientStop { position: 1.0; color: Theme.accent2 }
                            }

                            Text {
                                anchors.centerIn: parent
                                text: "Return to Home"
                                color: Theme.accentText
                                font.family: Theme.fontFamily
                                font.pixelSize: Math.round(13.5 * drawerRoot.uiScale)
                                font.weight: Font.Bold
                            }

                            MouseArea {
                                anchors.fill: parent
                                cursorShape: Qt.PointingHandCursor
                                onClicked: drawerRoot.returnHomeRequested()
                            }
                        }

                        Rectangle {
                            readonly property bool isBtnFocused: drawerRoot.activeTab === 0 && drawerRoot.focusedIndex === drawerRoot.quickTiles.length + 5
                            Layout.fillWidth: true
                            Layout.preferredHeight: Math.round(42 * drawerRoot.uiScale)
                            radius: Math.round(12 * drawerRoot.uiScale)
                            color: Qt.rgba(1, 1, 1, 0.04)
                            border.width: isBtnFocused ? 2 : 1
                            border.color: isBtnFocused ? Theme.focusKeyRing : Theme.glassBorder

                            Text {
                                anchors.centerIn: parent
                                text: "Switch Back to Old Version (Web Based)"
                                color: Theme.fg2
                                font.family: Theme.fontFamily
                                font.pixelSize: Math.round(12.5 * drawerRoot.uiScale)
                                font.weight: Font.DemiBold
                            }

                            MouseArea {
                                anchors.fill: parent
                                cursorShape: Qt.PointingHandCursor
                                onClicked: drawerRoot.switchLegacyRequested()
                            }
                        }
                    }

                    // ================= TAB 1: SYSTEM & TELEMETRY =================
                    ColumnLayout {
                        visible: drawerRoot.activeTab === 1
                        Layout.fillWidth: true
                        spacing: Math.round(12 * drawerRoot.uiScale)

                        Text {
                            text: "LIVE PERFORMANCE TELEMETRY"
                            color: Theme.fg2
                            font.family: Theme.fontFamily
                            font.pixelSize: Math.round(11 * drawerRoot.uiScale)
                            font.weight: Font.Bold
                            font.letterSpacing: 1.1
                        }

                        GridLayout {
                            Layout.fillWidth: true
                            columns: 2
                            columnSpacing: Math.round(8 * drawerRoot.uiScale)
                            rowSpacing: Math.round(8 * drawerRoot.uiScale)

                            Repeater {
                                model: [
                                    { k: "FRAMERATE", v: String(drawerRoot.perfMetrics.fps || "--") + " FPS", s: String(drawerRoot.perfMetrics.frameTimeMs || "--") },
                                    { k: "CPU LOAD", v: String(drawerRoot.perfMetrics.cpuPct || "--"), s: String(drawerRoot.perfMetrics.cpuTempC || "Active") },
                                    { k: "GPU LOAD", v: String(drawerRoot.perfMetrics.gpuPct || "--"), s: String(drawerRoot.perfMetrics.gpuTempC || "Active") },
                                    { k: "MEMORY", v: String(drawerRoot.perfMetrics.ramUsedGb || "--"), s: String(drawerRoot.perfMetrics.ramTotalGb || "") }
                                ]
                                delegate: Rectangle {
                                    required property var modelData
                                    Layout.fillWidth: true
                                    Layout.preferredHeight: Math.round(74 * drawerRoot.uiScale)
                                    radius: Math.round(12 * drawerRoot.uiScale)
                                    color: Qt.rgba(1, 1, 1, Theme.isLight ? 0.06 : 0.05)
                                    border.width: 1
                                    border.color: Theme.glassBorder

                                    Column {
                                        anchors.fill: parent
                                        anchors.margins: Math.round(10 * drawerRoot.uiScale)
                                        spacing: Math.round(2 * drawerRoot.uiScale)

                                        Text {
                                            text: modelData.k
                                            color: Theme.fg2
                                            font.family: Theme.fontFamily
                                            font.pixelSize: Math.round(10 * drawerRoot.uiScale)
                                            font.weight: Font.Bold
                                            font.letterSpacing: 0.8
                                        }
                                        Text {
                                            text: modelData.v
                                            color: Theme.accent
                                            font.family: Theme.fontFamily
                                            font.pixelSize: Math.round(18 * drawerRoot.uiScale)
                                            font.weight: Font.Bold
                                        }
                                        Text {
                                            text: modelData.s
                                            color: Theme.fg2
                                            font.family: Theme.fontFamily
                                            font.pixelSize: Math.round(11 * drawerRoot.uiScale)
                                        }
                                    }
                                }
                            }
                        }

                        Repeater {
                            model: [
                                { idx: 0, title: "Floating Performance HUD", val: drawerRoot.fpsHudEnabled ? "On" : "Off" },
                                { idx: 1, title: "HUD Placement", val: Theme.perfHudPosition },
                                { idx: 2, title: "System Updates (v" + drawerRoot.versionText + ")", val: drawerRoot.updateButtonLabel },
                                { idx: 3, title: "System Diagnostics", val: "Open" },
                                { idx: 4, title: "Shell Renderer", val: "Switch to Web" }
                            ]
                            delegate: Rectangle {
                                required property var modelData
                                readonly property bool isRowFoc: drawerRoot.activeTab === 1 && drawerRoot.focusedIndex === modelData.idx
                                Layout.fillWidth: true
                                Layout.preferredHeight: Math.round(50 * drawerRoot.uiScale)
                                radius: Math.round(12 * drawerRoot.uiScale)
                                color: isRowFoc ? Theme.withAlpha(Theme.accent, 0.14) : Theme.glass
                                border.width: isRowFoc ? 2 : 1
                                border.color: isRowFoc ? Theme.focusKeyRing : Theme.glassBorder

                                RowLayout {
                                    anchors.fill: parent
                                    anchors.leftMargin: Math.round(14 * drawerRoot.uiScale)
                                    anchors.rightMargin: Math.round(14 * drawerRoot.uiScale)

                                    Text {
                                        Layout.fillWidth: true
                                        text: modelData.title
                                        color: Theme.fg
                                        font.family: Theme.fontFamily
                                        font.pixelSize: Math.round(13 * drawerRoot.uiScale)
                                        font.weight: Font.DemiBold
                                        elide: Text.ElideRight
                                    }
                                    Text {
                                        text: modelData.val
                                        color: Theme.accent
                                        font.family: Theme.fontFamily
                                        font.pixelSize: Math.round(12 * drawerRoot.uiScale)
                                        font.weight: Font.Bold
                                    }
                                }

                                MouseArea {
                                    anchors.fill: parent
                                    cursorShape: Qt.PointingHandCursor
                                    onClicked: {
                                        drawerRoot.focusedIndex = modelData.idx
                                        drawerRoot.triggerFocused()
                                    }
                                }
                            }
                        }
                    }

                    // ================= TAB 2: TASKS =================
                    ColumnLayout {
                        visible: drawerRoot.activeTab === 2
                        Layout.fillWidth: true
                        spacing: Math.round(10 * drawerRoot.uiScale)

                        Text {
                            text: "RUNNING GAMES & APPS"
                            color: Theme.fg2
                            font.family: Theme.fontFamily
                            font.pixelSize: Math.round(11 * drawerRoot.uiScale)
                            font.weight: Font.Bold
                            font.letterSpacing: 1.1
                        }

                        Rectangle {
                            visible: !drawerRoot.runningTasks || drawerRoot.runningTasks.length === 0
                            Layout.fillWidth: true
                            Layout.preferredHeight: Math.round(90 * drawerRoot.uiScale)
                            radius: Math.round(14 * drawerRoot.uiScale)
                            color: Theme.glass
                            border.width: 1
                            border.color: Theme.glassBorder

                            Text {
                                anchors.centerIn: parent
                                text: "No games or apps currently running."
                                color: Theme.fg2
                                font.family: Theme.fontFamily
                                font.pixelSize: Math.round(13 * drawerRoot.uiScale)
                            }
                        }

                        Repeater {
                            model: drawerRoot.runningTasks
                            delegate: Rectangle {
                                id: taskCard
                                required property var modelData
                                required property int index
                                Layout.fillWidth: true
                                Layout.preferredHeight: Math.round(78 * drawerRoot.uiScale)
                                radius: Math.round(14 * drawerRoot.uiScale)
                                color: Theme.glass
                                border.width: 1
                                border.color: Theme.glassBorder

                                ColumnLayout {
                                    anchors.fill: parent
                                    anchors.margins: Math.round(12 * drawerRoot.uiScale)
                                    spacing: Math.round(8 * drawerRoot.uiScale)

                                    RowLayout {
                                        Layout.fillWidth: true
                                        Text {
                                            Layout.fillWidth: true
                                            text: String(taskCard.modelData.title || "Running App")
                                            color: Theme.fg
                                            font.family: Theme.fontFamily
                                            font.pixelSize: Math.round(14 * drawerRoot.uiScale)
                                            font.weight: Font.Bold
                                            elide: Text.ElideRight
                                        }
                                        Text {
                                            text: String(taskCard.modelData.source || "Active")
                                            color: Theme.ok
                                            font.family: Theme.fontFamily
                                            font.pixelSize: Math.round(11 * drawerRoot.uiScale)
                                            font.weight: Font.Bold
                                        }
                                    }

                                    RowLayout {
                                        Layout.fillWidth: true
                                        spacing: Math.round(8 * drawerRoot.uiScale)

                                        Rectangle {
                                            readonly property bool foc: drawerRoot.activeTab === 2 && drawerRoot.focusedIndex === taskCard.index * 2
                                            Layout.fillWidth: true
                                            Layout.preferredHeight: Math.round(30 * drawerRoot.uiScale)
                                            radius: Math.round(8 * drawerRoot.uiScale)
                                            color: foc ? Theme.accent : Qt.rgba(1, 1, 1, 0.08)
                                            border.width: foc ? 0 : 1
                                            border.color: Theme.glassBorder

                                            Text {
                                                anchors.centerIn: parent
                                                text: "Focus"
                                                color: foc ? Theme.accentText : Theme.fg
                                                font.family: Theme.fontFamily
                                                font.pixelSize: Math.round(12 * drawerRoot.uiScale)
                                                font.weight: Font.Bold
                                            }
                                            MouseArea {
                                                anchors.fill: parent
                                                cursorShape: Qt.PointingHandCursor
                                                onClicked: drawerRoot.focusTaskRequested(
                                                    String(taskCard.modelData.id || ""),
                                                    String(taskCard.modelData.title || ""),
                                                    Number(taskCard.modelData.pid || 0)
                                                )
                                            }
                                        }

                                        Rectangle {
                                            readonly property bool foc: drawerRoot.activeTab === 2 && drawerRoot.focusedIndex === taskCard.index * 2 + 1
                                            Layout.fillWidth: true
                                            Layout.preferredHeight: Math.round(30 * drawerRoot.uiScale)
                                            radius: Math.round(8 * drawerRoot.uiScale)
                                            color: foc ? Theme.dangerStrong : Qt.rgba(239/255, 68/255, 68/255, 0.16)
                                            border.width: foc ? 0 : 1
                                            border.color: Qt.rgba(248/255, 113/255, 113/255, 0.45)

                                            Text {
                                                anchors.centerIn: parent
                                                text: "Force Stop"
                                                color: foc ? "#ffffff" : "#fecaca"
                                                font.family: Theme.fontFamily
                                                font.pixelSize: Math.round(12 * drawerRoot.uiScale)
                                                font.weight: Font.Bold
                                            }
                                            MouseArea {
                                                anchors.fill: parent
                                                cursorShape: Qt.PointingHandCursor
                                                onClicked: drawerRoot.terminateTaskRequested(
                                                    String(taskCard.modelData.id || ""),
                                                    String(taskCard.modelData.title || ""),
                                                    Number(taskCard.modelData.pid || 0)
                                                )
                                            }
                                        }
                                    }
                                }
                            }
                        }
                    }

                    // ================= TAB 3: ALERTS =================
                    ColumnLayout {
                        visible: drawerRoot.activeTab === 3
                        Layout.fillWidth: true
                        spacing: Math.round(10 * drawerRoot.uiScale)

                        RowLayout {
                            Layout.fillWidth: true
                            Text {
                                text: "RECENT ALERTS"
                                color: Theme.fg2
                                font.family: Theme.fontFamily
                                font.pixelSize: Math.round(11 * drawerRoot.uiScale)
                                font.weight: Font.Bold
                                font.letterSpacing: 1.1
                            }
                            Item { Layout.fillWidth: true }
                            Rectangle {
                                Layout.preferredWidth: Math.round(82 * drawerRoot.uiScale)
                                Layout.preferredHeight: Math.round(28 * drawerRoot.uiScale)
                                radius: Math.round(8 * drawerRoot.uiScale)
                                color: Theme.glass
                                border.width: drawerRoot.activeTab === 3 ? 2 : 1
                                border.color: drawerRoot.activeTab === 3 ? Theme.focusKeyRing : Theme.glassBorder

                                Text {
                                    anchors.centerIn: parent
                                    text: "Clear All"
                                    color: Theme.fg
                                    font.family: Theme.fontFamily
                                    font.pixelSize: Math.round(11 * drawerRoot.uiScale)
                                    font.weight: Font.DemiBold
                                }
                                MouseArea {
                                    anchors.fill: parent
                                    cursorShape: Qt.PointingHandCursor
                                    onClicked: drawerRoot.clearAlertsRequested()
                                }
                            }
                        }

                        Rectangle {
                            visible: !drawerRoot.alertsList || drawerRoot.alertsList.length === 0
                            Layout.fillWidth: true
                            Layout.preferredHeight: Math.round(88 * drawerRoot.uiScale)
                            radius: Math.round(14 * drawerRoot.uiScale)
                            color: Theme.glass
                            border.width: 1
                            border.color: Theme.glassBorder

                            Text {
                                anchors.centerIn: parent
                                text: "No notifications right now."
                                color: Theme.fg2
                                font.family: Theme.fontFamily
                                font.pixelSize: Math.round(13 * drawerRoot.uiScale)
                            }
                        }

                        Repeater {
                            model: drawerRoot.alertsList
                            delegate: Rectangle {
                                required property var modelData
                                Layout.fillWidth: true
                                Layout.preferredHeight: Math.round(58 * drawerRoot.uiScale)
                                radius: Math.round(12 * drawerRoot.uiScale)
                                color: Theme.glass
                                border.width: 1
                                border.color: Theme.glassBorder

                                RowLayout {
                                    anchors.fill: parent
                                    anchors.leftMargin: Math.round(14 * drawerRoot.uiScale)
                                    anchors.rightMargin: Math.round(14 * drawerRoot.uiScale)
                                    spacing: Math.round(10 * drawerRoot.uiScale)

                                    Text {
                                        Layout.fillWidth: true
                                        text: String(modelData.title || "")
                                        color: Theme.fg
                                        font.family: Theme.fontFamily
                                        font.pixelSize: Math.round(13 * drawerRoot.uiScale)
                                        font.weight: Font.DemiBold
                                        elide: Text.ElideRight
                                    }
                                    Text {
                                        text: String(modelData.time || "")
                                        color: Theme.fg2
                                        font.family: Theme.fontFamily
                                        font.pixelSize: Math.round(11 * drawerRoot.uiScale)
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }
    }
}
