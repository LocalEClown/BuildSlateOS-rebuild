import QtQuick
import QtQuick.Layouts
import tokens 1.0

// Exact 1:1 port of .guide-drawer (styles.css lines 2400-2680 & 5768-5969)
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
    property bool muted: false
    property bool wifiEnabled: false
    property bool bluetoothEnabled: false
    property bool gameModeEnabled: false
    property bool fpsHudEnabled: false
    property string themeName: "dark"
    property string updateButtonLabel: "Check for Updates"
    property bool updateAvailable: false
    property string versionText: "0.9.8"

    signal closeRequested()
    signal openPowerRequested()
    signal openSettingsRequested()
    signal openDiagnosticsRequested()
    signal returnHomeRequested()
    signal toggleMuteRequested()
    signal setVolumeRequested(int vol)
    signal stepVolumeRequested(int delta)
    signal toggleWifiRequested()
    signal toggleBluetoothRequested()
    signal toggleGameModeRequested()
    signal toggleFpsHudRequested()
    signal cycleHudPosRequested()
    signal cycleThemeRequested()
    signal rescanLibraryRequested()
    signal checkOrInstallUpdateRequested()
    signal switchLegacyRequested()
    signal focusTaskRequested(string itemId, string title, int pid)
    signal terminateTaskRequested(string itemId, string title, int pid)
    signal clearAlertsRequested()

    readonly property int panelW: Math.max(360, Math.min(Math.round(parent.width * 0.44), Math.round(Math.max(420, drawerWidth) * uiScale)))
    readonly property var tabLabels: ["Controls", "System", "Tasks", "Alerts"]

    readonly property var quickTiles: [
        { id: "mute", label: muted ? "Unmute" : "Mute", icon: muted ? "volume_mute" : "volume", active: muted },
        { id: "wifi", label: "Wi-Fi", icon: "wifi", active: wifiEnabled },
        { id: "bt", label: "Bluetooth", icon: "bluetooth", active: bluetoothEnabled },
        { id: "gamemode", label: "GameMode", icon: "controller", active: gameModeEnabled },
        { id: "hud", label: "Perf HUD", icon: "hud", active: fpsHudEnabled },
        { id: "theme", label: themeName.charAt(0).toUpperCase() + themeName.slice(1), icon: "theme", active: false },
        { id: "rescan", label: "Rescan", icon: "refresh", active: false },
        { id: "updates", label: updateAvailable ? "Install Upd" : "Updates", icon: "update", active: updateAvailable }
    ]

    function currentTabItemCount() {
        if (activeTab === 0) return quickTiles.length + 4 // 8 quick tiles + volume row + Open Settings + Return Home + Switch Web
        if (activeTab === 1) return 5 // HUD toggle, HUD pos, Updates, Diagnostics, Switch Web
        if (activeTab === 2) return Math.max(1, (runningTasks ? runningTasks.length : 0) * 2)
        return 1 // Clear alerts
    }

    function moveTab(delta) {
        var next = (activeTab + delta + tabLabels.length) % tabLabels.length
        activeTab = next
        focusedIndex = 0
    }

    function moveFocus(delta) {
        var total = currentTabItemCount()
        if (total <= 0) return
        focusedIndex = (focusedIndex + delta + total) % total
    }

    function adjustHorizontal(delta) {
        if (activeTab === 0) {
            if (focusedIndex < quickTiles.length) {
                var col = focusedIndex % 4
                var row = Math.floor(focusedIndex / 4)
                var nextCol = Math.max(0, Math.min(3, col + delta))
                var cand = row * 4 + nextCol
                if (cand < quickTiles.length) focusedIndex = cand
                return
            }
            if (focusedIndex === quickTiles.length) {
                stepVolumeRequested(delta * 5)
                return
            }
        }
        if (activeTab === 1 && focusedIndex === 1) {
            cycleHudPosRequested()
            return
        }
        moveTab(delta)
    }

    function triggerFocused() {
        if (activeTab === 0) {
            if (focusedIndex < quickTiles.length) {
                triggerQuickTile(quickTiles[focusedIndex].id)
                return
            }
            var extra = focusedIndex - quickTiles.length
            if (extra === 0) toggleMuteRequested()
            else if (extra === 1) openSettingsRequested()
            else if (extra === 2) returnHomeRequested()
            else if (extra === 3) switchLegacyRequested()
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
        else if (tid === "wifi") toggleWifiRequested()
        else if (tid === "bt") toggleBluetoothRequested()
        else if (tid === "gamemode") toggleGameModeRequested()
        else if (tid === "hud") toggleFpsHudRequested()
        else if (tid === "theme") cycleThemeRequested()
        else if (tid === "rescan") rescanLibraryRequested()
        else if (tid === "updates") checkOrInstallUpdateRequested()
    }

    anchors.fill: parent
    visible: open || panel.opacity > 0.01
    z: 80

    // Dim backdrop
    Rectangle {
        anchors.fill: parent
        color: Qt.rgba(0, 0, 0, drawerRoot.open ? 0.44 : 0.0)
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

        // Prevent clicks inside panel from closing backdrop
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

            // Header (.guide-head): gradient rgba(accent,0.12) -> rgba(accent2,0.18) over Theme.panel
            Rectangle {
                Layout.fillWidth: true
                Layout.preferredHeight: Math.round(92 * drawerRoot.uiScale)
                color: Theme.panelSolid

                Rectangle {
                    anchors.fill: parent
                    gradient: Gradient {
                        orientation: Gradient.Horizontal
                        GradientStop { position: 0.0; color: Theme.withAlpha(Theme.accent, 0.12) }
                        GradientStop { position: 1.0; color: Theme.withAlpha(Theme.accent2, 0.18) }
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
                    anchors.leftMargin: Math.round(20 * drawerRoot.uiScale)
                    anchors.rightMargin: Math.round(20 * drawerRoot.uiScale)
                    anchors.topMargin: Math.round(14 * drawerRoot.uiScale)
                    anchors.bottomMargin: Math.round(12 * drawerRoot.uiScale)
                    spacing: Math.round(10 * drawerRoot.uiScale)

                    ColumnLayout {
                        Layout.fillWidth: true
                        spacing: Math.round(3 * drawerRoot.uiScale)

                        Text {
                            text: "Quick Guide Bar"
                            color: Theme.fg
                            font.family: Theme.fontFamily
                            font.pixelSize: Math.round(20 * drawerRoot.uiScale)
                            font.weight: Font.Bold
                        }

                        Text {
                            Layout.fillWidth: true
                            text: "Quick toggles, audio, system & tasks"
                            color: Theme.fg2
                            font.family: Theme.fontFamily
                            font.pixelSize: Math.round(12 * drawerRoot.uiScale)
                            elide: Text.ElideRight
                        }
                    }

                    // Power button (red-tinted)
                    Rectangle {
                        Layout.preferredWidth: Math.round(68 * drawerRoot.uiScale)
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
                        Layout.preferredWidth: Math.round(74 * drawerRoot.uiScale)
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
                Layout.preferredHeight: Math.round(56 * drawerRoot.uiScale)

                RowLayout {
                    anchors.fill: parent
                    anchors.leftMargin: Math.round(20 * drawerRoot.uiScale)
                    anchors.rightMargin: Math.round(20 * drawerRoot.uiScale)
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
                                GradientStop { position: 0.0; color: Theme.accent }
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
                    width: parent.width - Math.round(40 * drawerRoot.uiScale)
                    x: Math.round(20 * drawerRoot.uiScale)
                    y: Math.round(6 * drawerRoot.uiScale)
                    spacing: Math.round(14 * drawerRoot.uiScale)

                    // ================= TAB 0: CONTROLS =================
                    ColumnLayout {
                        visible: drawerRoot.activeTab === 0
                        Layout.fillWidth: true
                        spacing: Math.round(14 * drawerRoot.uiScale)

                        // 4-column Quick Controls Grid (.guide-quick-grid)
                        GridLayout {
                            Layout.fillWidth: true
                            columns: 4
                            columnSpacing: Math.round(8 * drawerRoot.uiScale)
                            rowSpacing: Math.round(8 * drawerRoot.uiScale)

                            Repeater {
                                model: drawerRoot.quickTiles
                                delegate: Item {
                                    id: tileWrap
                                    required property var modelData
                                    required property int index
                                    readonly property bool isTileFocused: drawerRoot.activeTab === 0 && drawerRoot.focusedIndex === index
                                    readonly property bool isTileActive: Boolean(modelData.active)

                                    Layout.fillWidth: true
                                    Layout.preferredHeight: Math.round(76 * drawerRoot.uiScale)
                                    scale: isTileFocused ? 1.045 : 1.0
                                    Behavior on scale { NumberAnimation { duration: 140; easing.type: Easing.OutCubic } }

                                    Rectangle {
                                        anchors.fill: parent
                                        radius: Math.round(14 * drawerRoot.uiScale)
                                        color: tileWrap.isTileActive ? Theme.accent : Qt.rgba(1, 1, 1, Theme.isLight ? 0.08 : 0.06)
                                        border.width: tileWrap.isTileFocused ? 2 : 1
                                        border.color: tileWrap.isTileFocused
                                                      ? Theme.focusKeyRing
                                                      : (tileWrap.isTileActive ? "transparent" : Theme.glassBorder)
                                        gradient: tileWrap.isTileActive ? activeTileGrad : null

                                        Gradient {
                                            id: activeTileGrad
                                            orientation: Gradient.Horizontal
                                            GradientStop { position: 0.0; color: Theme.accent }
                                            GradientStop { position: 1.0; color: Theme.accent2 }
                                        }

                                        Column {
                                            anchors.centerIn: parent
                                            spacing: Math.round(6 * drawerRoot.uiScale)

                                            VectorIcon {
                                                anchors.horizontalCenter: parent.horizontalCenter
                                                width: Math.round(22 * drawerRoot.uiScale)
                                                height: Math.round(22 * drawerRoot.uiScale)
                                                iconName: String(tileWrap.modelData.icon || "settings")
                                                color: tileWrap.isTileActive ? Theme.accentText : Theme.fg
                                            }

                                            Text {
                                                anchors.horizontalCenter: parent.horizontalCenter
                                                text: String(tileWrap.modelData.label || "")
                                                color: tileWrap.isTileActive ? Theme.accentText : Theme.fg
                                                font.family: Theme.fontFamily
                                                font.pixelSize: Math.round(11 * drawerRoot.uiScale)
                                                font.weight: tileWrap.isTileActive ? Font.Bold : Font.DemiBold
                                            }
                                        }

                                        MouseArea {
                                            anchors.fill: parent
                                            cursorShape: Qt.PointingHandCursor
                                            onClicked: {
                                                drawerRoot.focusedIndex = tileWrap.index
                                                drawerRoot.triggerQuickTile(tileWrap.modelData.id)
                                            }
                                        }
                                    }
                                }
                            }
                        }

                        // System Volume Slider Card
                        Rectangle {
                            readonly property bool isVolFocused: drawerRoot.activeTab === 0 && drawerRoot.focusedIndex === drawerRoot.quickTiles.length
                            Layout.fillWidth: true
                            Layout.preferredHeight: Math.round(78 * drawerRoot.uiScale)
                            radius: Math.round(14 * drawerRoot.uiScale)
                            color: Qt.rgba(1, 1, 1, Theme.isLight ? 0.06 : 0.05)
                            border.width: isVolFocused ? 2 : 1
                            border.color: isVolFocused ? Theme.focusKeyRing : Theme.glassBorder

                            ColumnLayout {
                                anchors.fill: parent
                                anchors.margins: Math.round(12 * drawerRoot.uiScale)
                                spacing: Math.round(8 * drawerRoot.uiScale)

                                RowLayout {
                                    Layout.fillWidth: true
                                    Text {
                                        text: drawerRoot.muted ? "System Volume (Muted)" : "System Volume"
                                        color: Theme.fg
                                        font.family: Theme.fontFamily
                                        font.pixelSize: Math.round(13 * drawerRoot.uiScale)
                                        font.weight: Font.DemiBold
                                    }
                                    Item { Layout.fillWidth: true }
                                    Text {
                                        text: drawerRoot.volume + "%"
                                        color: Theme.accent
                                        font.family: Theme.fontFamily
                                        font.pixelSize: Math.round(13 * drawerRoot.uiScale)
                                        font.weight: Font.Bold
                                    }
                                }

                                // Interactive Volume Bar
                                Item {
                                    id: volTrack
                                    Layout.fillWidth: true
                                    Layout.preferredHeight: Math.round(20 * drawerRoot.uiScale)

                                    Rectangle {
                                        anchors.verticalCenter: parent.verticalCenter
                                        width: parent.width
                                        height: Math.round(8 * drawerRoot.uiScale)
                                        radius: height / 2
                                        color: Qt.rgba(0, 0, 0, 0.35)
                                        border.width: 1
                                        border.color: Theme.glassBorder

                                        Rectangle {
                                            width: Math.max(height, parent.width * Math.max(0, Math.min(100, drawerRoot.volume)) / 100.0)
                                            height: parent.height
                                            radius: height / 2
                                            gradient: Gradient {
                                                orientation: Gradient.Horizontal
                                                GradientStop { position: 0.0; color: Theme.accent }
                                                GradientStop { position: 1.0; color: Theme.accent2 }
                                            }
                                        }
                                    }

                                    MouseArea {
                                        anchors.fill: parent
                                        cursorShape: Qt.PointingHandCursor
                                        onPressed: function(mouse) {
                                            var pct = Math.round((mouse.x / Math.max(1, width)) * 100)
                                            drawerRoot.setVolumeRequested(Math.max(0, Math.min(100, pct)))
                                        }
                                        onPositionChanged: function(mouse) {
                                            if (pressed) {
                                                var pct = Math.round((mouse.x / Math.max(1, width)) * 100)
                                                drawerRoot.setVolumeRequested(Math.max(0, Math.min(100, pct)))
                                            }
                                        }
                                    }
                                }
                            }
                        }

                        // Launcher Navigation Section
                        Text {
                            text: "LAUNCHER NAVIGATION"
                            color: Theme.fg2
                            font.family: Theme.fontFamily
                            font.pixelSize: Math.round(11 * drawerRoot.uiScale)
                            font.weight: Font.Bold
                            font.letterSpacing: 1.1
                        }

                        // Open Settings button
                        Rectangle {
                            readonly property bool isBtnFocused: drawerRoot.activeTab === 0 && drawerRoot.focusedIndex === drawerRoot.quickTiles.length + 1
                            Layout.fillWidth: true
                            Layout.preferredHeight: Math.round(46 * drawerRoot.uiScale)
                            radius: Math.round(12 * drawerRoot.uiScale)
                            color: Theme.glass
                            border.width: isBtnFocused ? 2 : 1
                            border.color: isBtnFocused ? Theme.focusKeyRing : Theme.glassBorder

                            Text {
                                anchors.centerIn: parent
                                text: "Open Settings"
                                color: Theme.fg
                                font.family: Theme.fontFamily
                                font.pixelSize: Math.round(14 * drawerRoot.uiScale)
                                font.weight: Font.DemiBold
                            }

                            MouseArea {
                                anchors.fill: parent
                                cursorShape: Qt.PointingHandCursor
                                onClicked: drawerRoot.openSettingsRequested()
                            }
                        }

                        // Return to Home (cyan-purple gradient primary button)
                        Rectangle {
                            readonly property bool isBtnFocused: drawerRoot.activeTab === 0 && drawerRoot.focusedIndex === drawerRoot.quickTiles.length + 2
                            Layout.fillWidth: true
                            Layout.preferredHeight: Math.round(46 * drawerRoot.uiScale)
                            radius: Math.round(12 * drawerRoot.uiScale)
                            border.width: isBtnFocused ? 2 : 0
                            border.color: Theme.fg
                            gradient: Gradient {
                                orientation: Gradient.Horizontal
                                GradientStop { position: 0.0; color: Theme.accent }
                                GradientStop { position: 1.0; color: Theme.accent2 }
                            }

                            Text {
                                anchors.centerIn: parent
                                text: "Return to Home"
                                color: Theme.accentText
                                font.family: Theme.fontFamily
                                font.pixelSize: Math.round(14 * drawerRoot.uiScale)
                                font.weight: Font.Bold
                            }

                            MouseArea {
                                anchors.fill: parent
                                cursorShape: Qt.PointingHandCursor
                                onClicked: drawerRoot.returnHomeRequested()
                            }
                        }

                        // Switch to Legacy Web Shell button
                        Rectangle {
                            readonly property bool isBtnFocused: drawerRoot.activeTab === 0 && drawerRoot.focusedIndex === drawerRoot.quickTiles.length + 3
                            Layout.fillWidth: true
                            Layout.preferredHeight: Math.round(44 * drawerRoot.uiScale)
                            radius: Math.round(12 * drawerRoot.uiScale)
                            color: Qt.rgba(1, 1, 1, 0.04)
                            border.width: isBtnFocused ? 2 : 1
                            border.color: isBtnFocused ? Theme.focusKeyRing : Theme.glassBorder

                            Text {
                                anchors.centerIn: parent
                                text: "Switch Back to Old Version (Web Based)"
                                color: Theme.fg2
                                font.family: Theme.fontFamily
                                font.pixelSize: Math.round(13 * drawerRoot.uiScale)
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

                        // 2x2 .perf-metrics-grid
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

                        // System Action Rows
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
                                Layout.fillWidth: true
                                text: "RECENT ALERTS"
                                color: Theme.fg2
                                font.family: Theme.fontFamily
                                font.pixelSize: Math.round(11 * drawerRoot.uiScale)
                                font.weight: Font.Bold
                                font.letterSpacing: 1.1
                            }
                            Rectangle {
                                Layout.preferredWidth: Math.round(74 * drawerRoot.uiScale)
                                Layout.preferredHeight: Math.round(28 * drawerRoot.uiScale)
                                radius: Math.round(8 * drawerRoot.uiScale)
                                color: Theme.glass
                                border.width: drawerRoot.activeTab === 3 ? 2 : 1
                                border.color: drawerRoot.activeTab === 3 ? Theme.focusKeyRing : Theme.glassBorder

                                Text {
                                    anchors.centerIn: parent
                                    text: "Clear"
                                    color: Theme.fg
                                    font.family: Theme.fontFamily
                                    font.pixelSize: Math.round(12 * drawerRoot.uiScale)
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
                            Layout.preferredHeight: Math.round(90 * drawerRoot.uiScale)
                            radius: Math.round(14 * drawerRoot.uiScale)
                            color: Theme.glass
                            border.width: 1
                            border.color: Theme.glassBorder

                            Text {
                                anchors.centerIn: parent
                                text: "No alerts yet."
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
                                Layout.preferredHeight: Math.round(56 * drawerRoot.uiScale)
                                radius: Math.round(12 * drawerRoot.uiScale)
                                color: Theme.glass
                                border.width: 1
                                border.color: Theme.glassBorder

                                RowLayout {
                                    anchors.fill: parent
                                    anchors.margins: Math.round(12 * drawerRoot.uiScale)
                                    spacing: Math.round(8 * drawerRoot.uiScale)

                                    Text {
                                        Layout.fillWidth: true
                                        text: String(modelData.title || "")
                                        color: Theme.fg
                                        font.family: Theme.fontFamily
                                        font.pixelSize: Math.round(13 * drawerRoot.uiScale)
                                        wrapMode: Text.WordWrap
                                        maximumLineCount: 2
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
