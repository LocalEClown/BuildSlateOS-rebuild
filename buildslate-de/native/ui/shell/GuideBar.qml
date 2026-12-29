import QtQuick
import QtQuick.Layouts
import tokens 1.0

// Exact 1:1 visual & functional port of Web UI .guide-drawer (index.html lines 288-536 & styles.css lines 2398-2645)
// Features: Controls (4x/5x Quick Grid + Customize + 3 Audio Sliders + Per-App Sound Levels + Back-Paddle Mouse Mode),
// System (Live Guide Width slider, 2x2 Telemetry, Floating HUD + MangoHud + 6-Pos Placement + HUD Density, Updates),
// Tasks (Refresh + Focus/Close), Alerts (Test Alert + Clear All).
Item {
    id: drawerRoot
    property bool open: false
    property string side: "right" // "right" | "left"
    property int drawerWidth: 380
    property int activeTab: 0 // 0=Controls, 1=System, 2=Tasks, 3=Alerts
    property int focusedIndex: 0
    property real uiScale: 1.0

    property bool appRunning: false
    property string runningTitle: ""
    property var runningTasks: []
    property var alertsList: []
    property var perfMetrics: ({})
    property var appAudioStreams: []
    property int volume: 100
    property int musicVolume: 35
    property int sfxVolume: 55
    property bool muted: false
    property bool micMuted: false
    property bool wifiAvailable: true
    property bool wifiEnabled: false
    property bool bluetoothAvailable: true
    property bool bluetoothEnabled: false
    property bool surfsharkAvailable: false
    property bool surfsharkEnabled: false
    property bool touchpadEnabled: true
    property int brightnessPct: 85
    property bool gameModeEnabled: false
    property bool nightLightEnabled: false
    property bool stayAwakeEnabled: false
    property bool airplaneEnabled: false
    property bool dndEnabled: false
    property bool musicEnabled: true
    property bool fpsHudEnabled: false
    property bool mangohudEnabled: false
    property string perfHudPosition: "top-right"
    property string perfHudLevelName: "compact"
    property string backPaddleMode: "hold"
    property int quickGridCols: 4
    property var quickHiddenTiles: []
    property string themeName: "dark"
    property string updateButtonLabel: "Check for Updates"
    property bool updateAvailable: false
    property bool updateBusy: false
    property int updateProgressPct: 0
    property string updateStatusText: ""
    property bool forceNativeOnBoot: false
    property string versionText: "0.9.27"

    property bool customizeOpen: false
    property bool quickGridExpanded: false
    property bool perAppAudioExpanded: false
    property bool mouseModeToggle: false
    property var localOverrides: ({})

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
    signal setMangohudRequested(bool enabled)
    signal setPerfHudPositionRequested(string pos)
    signal setPerfHudLevelRequested(string lvl)
    signal setBackPaddleModeRequested(string mode)
    signal setQuickGridColsRequested(int cols)
    signal toggleQuickTileHiddenRequested(string tileId)
    signal toggleMusicRequested()
    signal cycleHudPosRequested()
    signal cycleThemeRequested()
    signal rescanLibraryRequested()
    signal checkOrInstallUpdateRequested()
    signal recheckUpdatesRequested()
    signal switchLegacyRequested()
    signal toggleForceNativeRequested()
    signal refreshAppAudioRequested()
    signal setAppAudioVolumeRequested(string streamId, int vol)
    signal toggleAppAudioMuteRequested(string streamId, bool muted)
    signal focusTaskRequested(string itemId, string title, int pid)
    signal terminateTaskRequested(string itemId, string title, int pid)
    signal clearAlertsRequested()
    signal testAlertRequested()
    signal sfxMove()
    signal sfxConfirm()

    readonly property int clampedDrawerW: Math.max(240, Math.min(760, drawerWidth > 0 ? drawerWidth : 380))
    // Match web drawer comfort width so 4x/5x Quick Control tiles match web proportions cleanly
    readonly property int panelW: Math.max(380, Math.min(Math.round((parent ? parent.width : 1920) * 0.58), Math.round(Math.max(clampedDrawerW, 430) * uiScale)))
    readonly property int effectiveGridCols: quickGridCols === 5 ? 5 : 4
    readonly property var tabLabels: ["Controls", "System", "Tasks", "Alerts"]
    readonly property color sectionTitleColor: Theme.mixColor(Theme.accent2, Theme.accent, 0.52, 1.0)
    readonly property color inactiveTileIconColor: Theme.mixColor(Theme.accent2, Theme.accent, 0.42, 1.0)

    function effBool(key, backendVal) {
        if (localOverrides && localOverrides.hasOwnProperty(key)) return Boolean(localOverrides[key])
        return Boolean(backendVal)
    }

    function setLocalOverride(key, val) {
        var next = ({})
        if (localOverrides) {
            for (var k in localOverrides) {
                if (localOverrides.hasOwnProperty(k)) next[k] = localOverrides[k]
            }
        }
        next[key] = Boolean(val)
        localOverrides = next
    }

    function clearLocalOverride(key) {
        if (!localOverrides || !localOverrides.hasOwnProperty(key)) return
        var next = ({})
        for (var k in localOverrides) {
            if (localOverrides.hasOwnProperty(k) && k !== key) next[k] = localOverrides[k]
        }
        localOverrides = next
    }

    onMutedChanged: clearLocalOverride("mute")
    onMicMutedChanged: clearLocalOverride("mic_mute")
    onFpsHudEnabledChanged: clearLocalOverride("fps_hud")
    onGameModeEnabledChanged: clearLocalOverride("game_mode")
    onNightLightEnabledChanged: clearLocalOverride("night_light")
    onStayAwakeEnabledChanged: clearLocalOverride("stay_awake")
    onWifiEnabledChanged: clearLocalOverride("wifi")
    onBluetoothEnabledChanged: clearLocalOverride("bluetooth")
    onAirplaneEnabledChanged: clearLocalOverride("airplane_mode")
    onDndEnabledChanged: clearLocalOverride("dnd")
    onTouchpadEnabledChanged: clearLocalOverride("touchpad")
    onSurfsharkEnabledChanged: clearLocalOverride("surfshark")
    onMusicEnabledChanged: clearLocalOverride("music")

    // Exact 1:1 order, labels, icons, subtitles, and unavailable states matching web GUIDE_BUILT_IN_TILES
    readonly property var allQuickTiles: [
        { id: "mute", label: "Mute All", sub: effBool("mute", muted) ? "Muted" : "Audio On", icon: effBool("mute", muted) ? "volume_mute" : "volume", active: effBool("mute", muted), unavailable: false },
        { id: "mic_mute", label: "Mic Mute", sub: effBool("mic_mute", micMuted) ? "Muted" : "Live", icon: effBool("mic_mute", micMuted) ? "mic_mute" : "mic", active: effBool("mic_mute", micMuted), unavailable: false },
        { id: "fps_hud", label: "FPS Overlay", sub: effBool("fps_hud", fpsHudEnabled) ? "On" : "Off", icon: "hud", active: effBool("fps_hud", fpsHudEnabled), unavailable: false },
        { id: "screenshot", label: "Screenshot", sub: "Capture", icon: "camera", active: false, unavailable: false },
        { id: "game_mode", label: "Game Mode", sub: effBool("game_mode", gameModeEnabled) ? "Active" : "Off", icon: "controller", active: effBool("game_mode", gameModeEnabled), unavailable: false },
        { id: "night_light", label: "Night Light", sub: effBool("night_light", nightLightEnabled) ? "Warm" : "Off", icon: "night_light", active: effBool("night_light", nightLightEnabled), unavailable: false },
        { id: "stay_awake", label: "Stay Awake", sub: effBool("stay_awake", stayAwakeEnabled) ? "Awake" : "Normal", icon: "stay_awake", active: effBool("stay_awake", stayAwakeEnabled), unavailable: false },
        { id: "wifi", label: "Wi-Fi", sub: wifiAvailable ? (effBool("wifi", wifiEnabled) ? "On" : "Off") : "No HW", icon: "wifi", active: wifiAvailable && effBool("wifi", wifiEnabled), unavailable: !wifiAvailable },
        { id: "bluetooth", label: "Bluetooth", sub: bluetoothAvailable ? (effBool("bluetooth", bluetoothEnabled) ? "On" : "Off") : "No HW", icon: "bluetooth", active: bluetoothAvailable && effBool("bluetooth", bluetoothEnabled), unavailable: !bluetoothAvailable },
        { id: "airplane_mode", label: "Airplane", sub: effBool("airplane_mode", airplaneEnabled) ? "On" : "Off", icon: "airplane", active: effBool("airplane_mode", airplaneEnabled), unavailable: false },
        { id: "dnd", label: "Do Not Disturb", sub: effBool("dnd", dndEnabled) ? "Silenced" : "Off", icon: "dnd", active: effBool("dnd", dndEnabled), unavailable: false },
        { id: "touchpad", label: "Touchpad", sub: effBool("touchpad", touchpadEnabled) ? "Enabled" : "Disabled", icon: "touchpad", active: effBool("touchpad", touchpadEnabled), unavailable: false },
        { id: "brightness_down", label: "Bright -", sub: (brightnessPct > 0 ? (brightnessPct + "%") : "-10%"), icon: "brightness_down", active: false, unavailable: false },
        { id: "brightness_up", label: "Bright +", sub: (brightnessPct > 0 ? (brightnessPct + "%") : "+10%"), icon: "brightness_up", active: false, unavailable: false },
        { id: "mouse_mode", label: "Mouse Mode", sub: mouseModeToggle ? "On" : "Off", icon: "mouse", active: mouseModeToggle, unavailable: false },
        { id: "surfshark", label: "Surfshark", sub: surfsharkAvailable ? (effBool("surfshark", surfsharkEnabled) ? "Connected" : "Off") : "Setup", icon: "shield", active: surfsharkAvailable && effBool("surfshark", surfsharkEnabled), unavailable: false },
        { id: "system_monitor", label: "Sys Monitor", sub: "", icon: "sysmon", active: false, unavailable: false },
        { id: "console", label: "Console", sub: "", icon: "terminal", active: false, unavailable: false },
        { id: "calculator", label: "Calculator", sub: "", icon: "calculator", active: false, unavailable: false },
        { id: "dolphin", label: "Dolphin", sub: "Files", icon: "folder", active: false, unavailable: false },
        { id: "pc_settings", label: "PC Settings", sub: "", icon: "settings", active: false, unavailable: false },
        { id: "osk", label: "Keyboard", sub: "", icon: "keyboard", active: false, unavailable: false },
        { id: "music", label: "Theme Music", sub: effBool("music", musicEnabled) ? "On" : "Off", icon: "music", active: effBool("music", musicEnabled), unavailable: false }
    ]

    function isTileHidden(tid) {
        if (!Array.isArray(quickHiddenTiles)) return false
        for (var i = 0; i < quickHiddenTiles.length; i++) {
            if (String(quickHiddenTiles[i]) === String(tid)) return true
        }
        return false
    }

    readonly property var quickTiles: {
        var out = []
        for (var i = 0; i < allQuickTiles.length; i++) {
            if (!isTileHidden(allQuickTiles[i].id)) out.push(allQuickTiles[i])
        }
        return out.length > 0 ? out : allQuickTiles
    }
    readonly property int collapsedTileCount: effectiveGridCols * 2
    readonly property bool hasMoreQuickTiles: quickTiles.length > collapsedTileCount
    readonly property int hiddenRowTileCount: Math.max(0, quickTiles.length - collapsedTileCount)
    readonly property var visibleQuickTiles: (quickGridExpanded || !hasMoreQuickTiles)
        ? quickTiles
        : quickTiles.slice(0, collapsedTileCount)
    readonly property int extraOffsetStart: visibleQuickTiles.length + (hasMoreQuickTiles ? 1 : 0)

    function currentTabItemCount() {
        if (customizeOpen) return 2 + allQuickTiles.length
        if (activeTab === 0) return extraOffsetStart + 5 // visible tiles + optional dropdown + 3 audio sliders + Settings + Return Home
        if (activeTab === 1) return 6 // Guide Width, Floating HUD, MangoHud, HUD Pos, Updates, Switch Web
        if (activeTab === 2) return Math.max(1, (runningTasks ? runningTasks.length : 0) * 2)
        return 2
    }

    function moveTab(delta) {
        customizeOpen = false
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
        if (customizeOpen) {
            if (focusedIndex <= 1) {
                setQuickGridColsRequested(effectiveGridCols === 5 ? 4 : 5)
                sfxMove()
            }
            return
        }
        if (activeTab === 0) {
            if (focusedIndex < visibleQuickTiles.length) {
                var cols = effectiveGridCols
                var col = focusedIndex % cols
                var row = Math.floor(focusedIndex / cols)
                var nextCol = Math.max(0, Math.min(cols - 1, col + delta))
                var cand = row * cols + nextCol
                if (cand < visibleQuickTiles.length) {
                    focusedIndex = cand
                    sfxMove()
                }
                return
            }
            var extraH = focusedIndex - extraOffsetStart
            if (extraH === 0) {
                stepVolumeRequested(delta * 5)
                sfxMove()
                return
            }
            if (extraH === 1) {
                setMusicVolumeRequested(Math.max(0, Math.min(100, musicVolume + delta * 5)))
                sfxMove()
                return
            }
            if (extraH === 2) {
                setSfxVolumeRequested(Math.max(0, Math.min(100, sfxVolume + delta * 5)))
                sfxMove()
                return
            }
        }
        if (activeTab === 1) {
            if (focusedIndex === 0) {
                var nextW = Math.max(240, Math.min(760, clampedDrawerW + delta * 20))
                setDrawerWidthRequested(nextW)
                sfxMove()
                return
            }
            if (focusedIndex === 3) {
                cycleHudPosRequested()
                sfxMove()
                return
            }
        }
        moveTab(delta)
    }

    function handleBack() {
        if (customizeOpen) {
            customizeOpen = false
            focusedIndex = 0
            sfxMove()
            return
        }
        closeRequested()
    }

    function triggerFocused() {
        sfxConfirm()
        if (customizeOpen) {
            if (focusedIndex === 0) setQuickGridColsRequested(4)
            else if (focusedIndex === 1) setQuickGridColsRequested(5)
            else {
                var cidx = focusedIndex - 2
                if (cidx >= 0 && cidx < allQuickTiles.length) {
                    toggleQuickTileHiddenRequested(String(allQuickTiles[cidx].id))
                }
            }
            return
        }
        if (activeTab === 0) {
            if (focusedIndex < visibleQuickTiles.length) {
                triggerQuickTile(visibleQuickTiles[focusedIndex].id)
                return
            }
            if (hasMoreQuickTiles && focusedIndex === visibleQuickTiles.length) {
                quickGridExpanded = !quickGridExpanded
                return
            }
            var extra = focusedIndex - extraOffsetStart
            if (extra === 0) toggleMuteRequested()
            else if (extra === 1) toggleMusicRequested()
            else if (extra === 2) setSfxVolumeRequested(sfxVolume > 0 ? 0 : 55)
            else if (extra === 3) openSettingsRequested()
            else if (extra === 4) returnHomeRequested()
            return
        }
        if (activeTab === 1) {
            if (focusedIndex === 0) setDrawerWidthRequested(380)
            else if (focusedIndex === 1) toggleFpsHudRequested()
            else if (focusedIndex === 2) setMangohudRequested(!mangohudEnabled)
            else if (focusedIndex === 3) cycleHudPosRequested()
            else if (focusedIndex === 4) checkOrInstallUpdateRequested()
            else if (focusedIndex === 5) switchLegacyRequested()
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
            if (focusedIndex === 0) testAlertRequested()
            else clearAlertsRequested()
        }
    }

    function triggerQuickTile(tid) {
        if (tid === "mute") { setLocalOverride("mute", !effBool("mute", muted)); toggleMuteRequested() }
        else if (tid === "mic_mute") { setLocalOverride("mic_mute", !effBool("mic_mute", micMuted)); quickActionRequested("mic_mute", ({})) }
        else if (tid === "fps_hud") { setLocalOverride("fps_hud", !effBool("fps_hud", fpsHudEnabled)); toggleFpsHudRequested() }
        else if (tid === "screenshot") { closeRequested(); quickActionRequested("screenshot", { delayMs: 350 }) }
        else if (tid === "game_mode") { setLocalOverride("game_mode", !effBool("game_mode", gameModeEnabled)); toggleGameModeRequested() }
        else if (tid === "night_light") { setLocalOverride("night_light", !effBool("night_light", nightLightEnabled)); quickActionRequested("night_light", ({})) }
        else if (tid === "stay_awake") { setLocalOverride("stay_awake", !effBool("stay_awake", stayAwakeEnabled)); quickActionRequested("stay_awake", ({})) }
        else if (tid === "wifi") { if (wifiAvailable) setLocalOverride("wifi", !effBool("wifi", wifiEnabled)); toggleWifiRequested() }
        else if (tid === "bluetooth") { if (bluetoothAvailable) setLocalOverride("bluetooth", !effBool("bluetooth", bluetoothEnabled)); toggleBluetoothRequested() }
        else if (tid === "airplane_mode" || tid === "airplane") { setLocalOverride("airplane_mode", !effBool("airplane_mode", airplaneEnabled)); quickActionRequested("airplane_mode", ({})) }
        else if (tid === "dnd") { setLocalOverride("dnd", !effBool("dnd", dndEnabled)); quickActionRequested("dnd", ({})) }
        else if (tid === "touchpad") { setLocalOverride("touchpad", !effBool("touchpad", touchpadEnabled)); quickActionRequested("touchpad", ({})) }
        else if (tid === "brightness_down" || tid === "bright_down") quickActionRequested("brightness_down", ({}))
        else if (tid === "brightness_up" || tid === "bright_up") quickActionRequested("brightness_up", ({}))
        else if (tid === "mouse_mode") mouseModeToggle = !mouseModeToggle
        else if (tid === "surfshark") { if (surfsharkAvailable) setLocalOverride("surfshark", !effBool("surfshark", surfsharkEnabled)); quickActionRequested("surfshark", ({})) }
        else if (tid === "system_monitor" || tid === "sysmon") { quickActionRequested("sysmon", ({})); closeRequested() }
        else if (tid === "console" || tid === "terminal") { quickActionRequested("console", ({})); closeRequested() }
        else if (tid === "calculator") { quickActionRequested("calculator", ({})); closeRequested() }
        else if (tid === "dolphin" || tid === "files") { quickActionRequested("dolphin", ({})); closeRequested() }
        else if (tid === "pc_settings") { quickActionRequested("pc-settings", ({})); closeRequested() }
        else if (tid === "osk") { closeRequested(); quickActionRequested("osk", ({})) }
        else if (tid === "music") { setLocalOverride("music", !effBool("music", musicEnabled)); toggleMusicRequested() }
    }

    onOpenChanged: {
        if (open) {
            customizeOpen = false
        }
    }

    anchors.fill: parent
    visible: open || panel.opacity > 0.01
    z: 80

    // Dim backdrop matching .guide-overlay rgba(5,7,12,0.76)
    Rectangle {
        anchors.fill: parent
        color: Qt.rgba(5/255, 7/255, 12/255, drawerRoot.open ? 0.62 : 0.0)
        Behavior on color { ColorAnimation { duration: 220 } }

        MouseArea {
            anchors.fill: parent
            enabled: drawerRoot.open
            onClicked: drawerRoot.closeRequested()
        }
    }

    // Drawer panel (.guide-drawer)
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
            color: Theme.mixColor(Theme.accent2, Theme.accent, 0.60, 1.0)
            z: 20
        }

        // Subtle inner edge ambient glow matching inset 2px 0 24px
        Rectangle {
            width: Math.round(24 * drawerRoot.uiScale)
            height: parent.height
            x: drawerRoot.side === "left" ? (parent.width - width) : 0
            z: 19
            gradient: Gradient {
                orientation: Gradient.Horizontal
                GradientStop { position: 0.0; color: drawerRoot.side === "left" ? "transparent" : Theme.withAlpha(Theme.accent2, 0.14) }
                GradientStop { position: 1.0; color: drawerRoot.side === "left" ? Theme.withAlpha(Theme.accent2, 0.14) : "transparent" }
            }
        }

        ColumnLayout {
            anchors.fill: parent
            spacing: 0

            // Header (.guide-head) — exact 1:1 layout with web Quick Guide Bar
            Rectangle {
                Layout.fillWidth: true
                Layout.preferredHeight: Math.round(88 * drawerRoot.uiScale)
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
                    height: 1.5
                    color: Theme.mixColor(Theme.accent2, Theme.glassBorder, 0.45, 0.9)
                }

                RowLayout {
                    anchors.fill: parent
                    anchors.leftMargin: Math.round(20 * drawerRoot.uiScale)
                    anchors.rightMargin: Math.round(20 * drawerRoot.uiScale)
                    anchors.topMargin: Math.round(16 * drawerRoot.uiScale)
                    anchors.bottomMargin: Math.round(14 * drawerRoot.uiScale)
                    spacing: Math.round(12 * drawerRoot.uiScale)

                    // Optional ← Back button in Customize subview
                    Rectangle {
                        visible: drawerRoot.customizeOpen
                        Layout.preferredWidth: Math.round(68 * drawerRoot.uiScale)
                        Layout.preferredHeight: Math.round(32 * drawerRoot.uiScale)
                        radius: Math.round(9 * drawerRoot.uiScale)
                        color: Theme.glass
                        border.width: 1
                        border.color: Theme.glassBorder
                        Row {
                            anchors.centerIn: parent
                            spacing: 4
                            VectorIcon { anchors.verticalCenter: parent.verticalCenter; width: Math.round(13 * drawerRoot.uiScale); height: width; iconName: "chevron_left"; color: Theme.fg }
                            Text { anchors.verticalCenter: parent.verticalCenter; text: "Back"; color: Theme.fg; font.family: Theme.fontFamily; font.pixelSize: Math.round(11.5 * drawerRoot.uiScale); font.weight: Font.DemiBold }
                        }
                        MouseArea {
                            anchors.fill: parent
                            cursorShape: Qt.PointingHandCursor
                            onClicked: drawerRoot.customizeOpen = false
                        }
                    }

                    Image {
                        visible: !drawerRoot.customizeOpen
                        Layout.preferredWidth: Math.round(22 * drawerRoot.uiScale)
                        Layout.preferredHeight: Math.round(22 * drawerRoot.uiScale)
                        source: "../assets/icon.svg"
                        fillMode: Image.PreserveAspectFit
                        smooth: true
                    }

                    ColumnLayout {
                        Layout.fillWidth: true
                        spacing: Math.round(3 * drawerRoot.uiScale)

                        Text {
                            Layout.fillWidth: true
                            text: drawerRoot.customizeOpen ? "Customize Quick Controls" : "Quick Guide Bar"
                            color: Theme.fg
                            font.family: Theme.fontFamily
                            font.pixelSize: Math.round(20 * drawerRoot.uiScale)
                            font.weight: Font.Bold
                            elide: Text.ElideRight
                        }

                        Text {
                            Layout.fillWidth: true
                            text: drawerRoot.customizeOpen
                                  ? "Choose grid density and which quick tiles are shown"
                                  : "Quick toggles, audio mixer, system, and running tasks"
                            color: Theme.fg2
                            font.family: Theme.fontFamily
                            font.pixelSize: Math.round(12 * drawerRoot.uiScale)
                            elide: Text.ElideRight
                        }
                    }

                    // Power button matching .guide-power-btn
                    Rectangle {
                        Layout.preferredWidth: Math.round(78 * drawerRoot.uiScale)
                        Layout.preferredHeight: Math.round(34 * drawerRoot.uiScale)
                        radius: Math.round(9 * drawerRoot.uiScale)
                        color: pwrMa.containsMouse ? Qt.rgba(239/255, 68/255, 68/255, 0.24) : Qt.rgba(239/255, 68/255, 68/255, 0.12)
                        border.width: 1
                        border.color: pwrMa.containsMouse ? "#f87171" : Qt.rgba(248/255, 113/255, 113/255, 0.45)

                        Row {
                            anchors.centerIn: parent
                            spacing: Math.round(5 * drawerRoot.uiScale)

                            VectorIcon {
                                anchors.verticalCenter: parent.verticalCenter
                                width: Math.round(14 * drawerRoot.uiScale)
                                height: width
                                iconName: "power"
                                color: Theme.isLight ? "#dc2626" : "#fecaca"
                            }

                            Text {
                                anchors.verticalCenter: parent.verticalCenter
                                text: "Power"
                                color: Theme.isLight ? "#dc2626" : "#fecaca"
                                font.family: Theme.fontFamily
                                font.pixelSize: Math.round(12 * drawerRoot.uiScale)
                                font.weight: Font.DemiBold
                            }
                        }

                        MouseArea {
                            id: pwrMa
                            anchors.fill: parent
                            hoverEnabled: true
                            cursorShape: Qt.PointingHandCursor
                            onClicked: drawerRoot.openPowerRequested()
                        }
                    }

                    // Close (B) button matching .ed-mini
                    Rectangle {
                        Layout.preferredWidth: Math.round(74 * drawerRoot.uiScale)
                        Layout.preferredHeight: Math.round(34 * drawerRoot.uiScale)
                        radius: Math.round(9 * drawerRoot.uiScale)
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

            // 4-Tab Bar (.guide-tabs) matching web border, padding, background, and gradient active tab
            Rectangle {
                visible: !drawerRoot.customizeOpen
                Layout.fillWidth: true
                Layout.preferredHeight: Math.round(56 * drawerRoot.uiScale)
                color: Qt.rgba(1, 1, 1, Theme.isLight ? 0.03 : 0.02)

                Rectangle {
                    anchors.bottom: parent.bottom
                    anchors.left: parent.left
                    anchors.right: parent.right
                    height: 1
                    color: Theme.glassBorder
                }

                RowLayout {
                    anchors.fill: parent
                    anchors.leftMargin: Math.round(20 * drawerRoot.uiScale)
                    anchors.rightMargin: Math.round(20 * drawerRoot.uiScale)
                    anchors.topMargin: Math.round(10 * drawerRoot.uiScale)
                    anchors.bottomMargin: Math.round(10 * drawerRoot.uiScale)
                    spacing: Math.round(6 * drawerRoot.uiScale)

                    Repeater {
                        model: drawerRoot.tabLabels
                        delegate: Item {
                            required property string modelData
                            required property int index
                            readonly property bool isTabActive: drawerRoot.activeTab === index

                            Layout.fillWidth: true
                            Layout.fillHeight: true

                            // Active glow underneath matching 0 4px 14px accent2 34%
                            Rectangle {
                                visible: isTabActive
                                anchors.fill: parent
                                anchors.topMargin: 2
                                anchors.bottomMargin: -3
                                radius: Math.round(10 * drawerRoot.uiScale)
                                color: Theme.withAlpha(Theme.accent2, 0.28)
                            }

                            Rectangle {
                                anchors.fill: parent
                                radius: Math.round(10 * drawerRoot.uiScale)
                                color: isTabActive ? Theme.accent : Qt.rgba(1, 1, 1, Theme.isLight ? 0.07 : 0.05)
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
                                    color: isTabActive ? "#090c12" : Theme.fg2
                                    font.family: Theme.fontFamily
                                    font.pixelSize: Math.round(12.5 * drawerRoot.uiScale)
                                    font.weight: Font.Bold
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
            }

            // Tab Body Scrollable Container (.guide-body)
            Flickable {
                Layout.fillWidth: true
                Layout.fillHeight: true
                contentWidth: width
                contentHeight: bodyColumn.implicitHeight + Math.round(30 * drawerRoot.uiScale)
                clip: true
                boundsBehavior: Flickable.StopAtBounds

                ColumnLayout {
                    id: bodyColumn
                    width: parent.width - Math.round(40 * drawerRoot.uiScale)
                    x: Math.round(20 * drawerRoot.uiScale)
                    y: Math.round(16 * drawerRoot.uiScale)
                    spacing: Math.round(18 * drawerRoot.uiScale)

                    // ================= CUSTOMIZE QUICK CONTROLS SUBVIEW =================
                    ColumnLayout {
                        visible: drawerRoot.customizeOpen
                        Layout.fillWidth: true
                        spacing: Math.round(12 * drawerRoot.uiScale)

                        Text {
                            text: "GRID DENSITY"
                            color: drawerRoot.sectionTitleColor
                            font.family: Theme.fontFamily
                            font.pixelSize: Math.round(11.5 * drawerRoot.uiScale)
                            font.weight: Font.Bold
                            font.letterSpacing: 1.4
                        }

                        RowLayout {
                            Layout.fillWidth: true
                            spacing: Math.round(8 * drawerRoot.uiScale)

                            Repeater {
                                model: [
                                    { cols: 4, label: "4×3 Compact" },
                                    { cols: 5, label: "5×3 Expanded" }
                                ]
                                delegate: Rectangle {
                                    required property var modelData
                                    required property int index
                                    readonly property bool isSel: drawerRoot.effectiveGridCols === modelData.cols
                                    readonly property bool isDensFoc: drawerRoot.customizeOpen && drawerRoot.focusedIndex === index
                                    Layout.fillWidth: true
                                    Layout.preferredHeight: Math.round(40 * drawerRoot.uiScale)
                                    radius: Math.round(10 * drawerRoot.uiScale)
                                    color: isSel ? Theme.withAlpha(Theme.accent, 0.22) : Theme.glass
                                    border.width: (isSel || isDensFoc) ? 2 : 1
                                    border.color: isDensFoc ? Theme.focusKeyRing : (isSel ? Theme.accent : Theme.glassBorder)
                                    Text {
                                        anchors.centerIn: parent
                                        text: modelData.label
                                        color: isSel ? Theme.accent : Theme.fg
                                        font.family: Theme.fontFamily
                                        font.pixelSize: Math.round(12.5 * drawerRoot.uiScale)
                                        font.weight: Font.Bold
                                    }
                                    MouseArea {
                                        anchors.fill: parent
                                        cursorShape: Qt.PointingHandCursor
                                        onClicked: drawerRoot.setQuickGridColsRequested(modelData.cols)
                                    }
                                }
                            }
                        }

                        Text {
                            text: "QUICK CONTROL TILES"
                            color: drawerRoot.sectionTitleColor
                            font.family: Theme.fontFamily
                            font.pixelSize: Math.round(11.5 * drawerRoot.uiScale)
                            font.weight: Font.Bold
                            font.letterSpacing: 1.4
                        }

                        Repeater {
                            model: drawerRoot.allQuickTiles
                            delegate: Rectangle {
                                required property var modelData
                                required property int index
                                readonly property bool isShown: !drawerRoot.isTileHidden(modelData.id)
                                readonly property bool isRowFoc: drawerRoot.customizeOpen && drawerRoot.focusedIndex === (2 + index)
                                Layout.fillWidth: true
                                Layout.preferredHeight: Math.round(44 * drawerRoot.uiScale)
                                radius: Math.round(10 * drawerRoot.uiScale)
                                color: isShown ? Theme.mixColor(Theme.accent, Theme.glass, 0.16, 0.92) : Theme.glass
                                border.width: isRowFoc ? 2 : 1
                                border.color: isRowFoc ? Theme.focusKeyRing : (isShown ? Theme.mixColor(Theme.accent2, Theme.accent, 0.66, 1.0) : Theme.glassBorder)
                                gradient: isShown ? checkedRowGrad : null

                                Gradient {
                                    id: checkedRowGrad
                                    orientation: Gradient.Horizontal
                                    GradientStop { position: 0.0; color: Theme.mixColor(Theme.accent, Theme.glass, 0.16, 0.92) }
                                    GradientStop { position: 1.0; color: Theme.mixColor(Theme.accent2, Theme.glass, 0.22, 0.92) }
                                }

                                RowLayout {
                                    anchors.fill: parent
                                    anchors.leftMargin: Math.round(12 * drawerRoot.uiScale)
                                    anchors.rightMargin: Math.round(12 * drawerRoot.uiScale)
                                    spacing: Math.round(10 * drawerRoot.uiScale)

                                    Rectangle {
                                        Layout.preferredWidth: Math.round(18 * drawerRoot.uiScale)
                                        Layout.preferredHeight: width
                                        radius: Math.round(5 * drawerRoot.uiScale)
                                        color: isShown ? Theme.accent : "transparent"
                                        border.width: isShown ? 0 : 1.5
                                        border.color: Theme.glassBorder
                                        Text {
                                            visible: isShown
                                            anchors.centerIn: parent
                                            text: "\u2713"
                                            color: "#090c12"
                                            font.pixelSize: Math.round(11 * drawerRoot.uiScale)
                                            font.weight: Font.Bold
                                        }
                                    }

                                    VectorIcon {
                                        Layout.preferredWidth: Math.round(17 * drawerRoot.uiScale)
                                        Layout.preferredHeight: width
                                        iconName: String(modelData.icon || "settings")
                                        color: isShown ? drawerRoot.inactiveTileIconColor : Theme.fg2
                                        accentColor: isShown ? Theme.accent2 : Theme.fg2
                                    }

                                    Text {
                                        Layout.fillWidth: true
                                        text: String(modelData.label || "")
                                        color: isShown ? Theme.fg : Theme.fg2
                                        font.family: Theme.fontFamily
                                        font.pixelSize: Math.round(13 * drawerRoot.uiScale)
                                        font.weight: Font.DemiBold
                                    }

                                    Text {
                                        text: isShown ? "Shown" : "Hidden"
                                        color: isShown ? Theme.accent : Theme.fg2
                                        font.family: Theme.fontFamily
                                        font.pixelSize: Math.round(11 * drawerRoot.uiScale)
                                        font.weight: Font.Bold
                                    }
                                }

                                MouseArea {
                                    anchors.fill: parent
                                    cursorShape: Qt.PointingHandCursor
                                    onClicked: drawerRoot.toggleQuickTileHiddenRequested(String(modelData.id))
                                }
                            }
                        }
                    }

                    // ================= TAB 0: CONTROLS =================
                    ColumnLayout {
                        visible: !drawerRoot.customizeOpen && drawerRoot.activeTab === 0
                        Layout.fillWidth: true
                        spacing: Math.round(12 * drawerRoot.uiScale)

                        // Quick Controls Header Row + Grid Density Toggle + Customize
                        RowLayout {
                            Layout.fillWidth: true
                            spacing: Math.round(8 * drawerRoot.uiScale)

                            Text {
                                Layout.fillWidth: true
                                text: "QUICK CONTROLS"
                                color: drawerRoot.sectionTitleColor
                                font.family: Theme.fontFamily
                                font.pixelSize: Math.round(11.5 * drawerRoot.uiScale)
                                font.weight: Font.Bold
                                font.letterSpacing: 1.4
                            }

                            Rectangle {
                                Layout.preferredWidth: Math.round(44 * drawerRoot.uiScale)
                                Layout.preferredHeight: Math.round(24 * drawerRoot.uiScale)
                                radius: Math.round(7 * drawerRoot.uiScale)
                                color: Theme.glass
                                border.width: 1
                                border.color: Theme.glassBorder
                                Text {
                                    anchors.centerIn: parent
                                    text: drawerRoot.effectiveGridCols === 5 ? "5×3" : "4×3"
                                    color: Theme.accent
                                    font.family: Theme.fontFamily
                                    font.pixelSize: Math.round(10.5 * drawerRoot.uiScale)
                                    font.weight: Font.Bold
                                }
                                MouseArea {
                                    anchors.fill: parent
                                    cursorShape: Qt.PointingHandCursor
                                    onClicked: drawerRoot.setQuickGridColsRequested(drawerRoot.effectiveGridCols === 5 ? 4 : 5)
                                }
                            }

                            Rectangle {
                                Layout.preferredWidth: Math.round(78 * drawerRoot.uiScale)
                                Layout.preferredHeight: Math.round(24 * drawerRoot.uiScale)
                                radius: Math.round(7 * drawerRoot.uiScale)
                                color: Theme.glass
                                border.width: 1
                                border.color: Theme.glassBorder
                                Text {
                                    anchors.centerIn: parent
                                    text: "Customize"
                                    color: Theme.fg
                                    font.family: Theme.fontFamily
                                    font.pixelSize: Math.round(10.5 * drawerRoot.uiScale)
                                    font.weight: Font.DemiBold
                                }
                                MouseArea {
                                    anchors.fill: parent
                                    cursorShape: Qt.PointingHandCursor
                                    onClicked: drawerRoot.customizeOpen = true
                                }
                            }
                        }

                        // Quick Controls Grid (.guide-quick-grid) — exact 1:1 web .guide-qtile look
                        GridLayout {
                            Layout.fillWidth: true
                            columns: drawerRoot.effectiveGridCols
                            columnSpacing: Math.round((drawerRoot.effectiveGridCols === 5 ? 8 : 9) * drawerRoot.uiScale)
                            rowSpacing: Math.round((drawerRoot.effectiveGridCols === 5 ? 8 : 9) * drawerRoot.uiScale)

                            Repeater {
                                model: drawerRoot.visibleQuickTiles
                                delegate: Item {
                                    id: tileWrap
                                    required property var modelData
                                    required property int index
                                    readonly property bool isTileFocused: !drawerRoot.customizeOpen && drawerRoot.activeTab === 0 && drawerRoot.focusedIndex === index
                                    readonly property bool isTileActive: Boolean(modelData.active)
                                    readonly property bool isUnavailable: Boolean(modelData.unavailable)
                                    readonly property string subTxt: String(modelData.sub || "")

                                    Layout.fillWidth: true
                                    Layout.preferredHeight: Math.round(76 * drawerRoot.uiScale)
                                    z: isTileFocused ? 4 : 1
                                    scale: isTileFocused ? 1.045 : 1.0
                                    opacity: (!isTileFocused && isUnavailable) ? 0.45 : 1.0
                                    Behavior on scale { NumberAnimation { duration: 130; easing.type: Easing.OutCubic } }

                                    // Soft outer focus halo matching .guide-qtile.keyfocus
                                    Rectangle {
                                        visible: tileWrap.isTileFocused
                                        anchors.fill: parent
                                        anchors.margins: -Math.round(5 * drawerRoot.uiScale)
                                        radius: Math.round(16 * drawerRoot.uiScale)
                                        color: Theme.withAlpha(Theme.accent2, 0.30)
                                    }

                                    Rectangle {
                                        anchors.fill: parent
                                        radius: Math.round(12 * drawerRoot.uiScale)
                                        color: tileWrap.isTileActive
                                               ? Theme.mixColor(Theme.accent, Theme.glass, 0.26, 0.92)
                                               : (tileMa.containsMouse ? Theme.glassHover : Theme.glass)
                                        border.width: tileWrap.isTileFocused ? 2 : 1
                                        border.color: tileWrap.isTileFocused
                                                      ? (tileWrap.isTileActive ? "#ffffff" : Theme.mixColor(Theme.accent2, "#ffffff", 0.80, 1.0))
                                                      : (tileWrap.isTileActive
                                                         ? Theme.mixColor(Theme.accent2, Theme.accent, 0.72, 1.0)
                                                         : (tileMa.containsMouse
                                                            ? Theme.mixColor(Theme.accent2, Theme.accent, 0.65, 1.0)
                                                            : Theme.glassBorder))
                                        gradient: tileWrap.isTileActive ? activeTileGlassGrad : null

                                        Gradient {
                                            id: activeTileGlassGrad
                                            orientation: Gradient.Horizontal
                                            GradientStop { position: 0.0; color: Theme.mixColor(Theme.accent, Theme.glass, 0.26, 0.92) }
                                            GradientStop { position: 1.0; color: Theme.mixColor(Theme.accent2, Theme.glass, 0.32, 0.92) }
                                        }

                                        Column {
                                            anchors.centerIn: parent
                                            width: parent.width - Math.round(10 * drawerRoot.uiScale)
                                            spacing: Math.round(4 * drawerRoot.uiScale)

                                            VectorIcon {
                                                anchors.horizontalCenter: parent.horizontalCenter
                                                width: Math.round(19 * drawerRoot.uiScale)
                                                height: width
                                                iconName: String(tileWrap.modelData.icon || "settings")
                                                color: tileWrap.isTileActive ? Theme.accent2 : drawerRoot.inactiveTileIconColor
                                                accentColor: tileWrap.isTileActive ? Theme.accent : Theme.accent2
                                            }

                                            Text {
                                                width: parent.width
                                                horizontalAlignment: Text.AlignHCenter
                                                text: String(tileWrap.modelData.label || "")
                                                color: Theme.fg
                                                font.family: Theme.fontFamily
                                                font.pixelSize: Math.round((drawerRoot.effectiveGridCols === 5 ? 9.6 : 10.8) * drawerRoot.uiScale)
                                                font.weight: Font.Bold
                                                elide: Text.ElideRight
                                            }

                                            Text {
                                                visible: tileWrap.subTxt.length > 0
                                                width: parent.width
                                                horizontalAlignment: Text.AlignHCenter
                                                text: tileWrap.subTxt
                                                color: tileWrap.isTileActive ? Theme.accent : Theme.fg2
                                                font.family: Theme.fontFamily
                                                font.pixelSize: Math.round(9.5 * drawerRoot.uiScale)
                                                font.weight: Font.DemiBold
                                                elide: Text.ElideRight
                                            }
                                        }

                                        // Subtle selected dot in top-right corner when toggle tile is active
                                        Rectangle {
                                            visible: tileWrap.isTileActive
                                            width: Math.round(7 * drawerRoot.uiScale)
                                            height: width
                                            radius: width / 2
                                            anchors.top: parent.top
                                            anchors.right: parent.right
                                            anchors.topMargin: Math.round(7 * drawerRoot.uiScale)
                                            anchors.rightMargin: Math.round(7 * drawerRoot.uiScale)
                                            color: Theme.accent
                                        }

                                        MouseArea {
                                            id: tileMa
                                            anchors.fill: parent
                                            hoverEnabled: true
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

                        // Dropdown button to reveal/collapse rows beyond the first 2 rows
                        Rectangle {
                            id: moreTilesBtn
                            visible: drawerRoot.hasMoreQuickTiles
                            readonly property bool isMoreFocused: !drawerRoot.customizeOpen && drawerRoot.activeTab === 0 && drawerRoot.focusedIndex === drawerRoot.visibleQuickTiles.length
                            Layout.fillWidth: true
                            Layout.preferredHeight: Math.round(34 * drawerRoot.uiScale)
                            radius: Math.round(10 * drawerRoot.uiScale)
                            color: moreMa.containsMouse ? Theme.glassHover : Theme.glass
                            border.width: isMoreFocused ? 2 : 1
                            border.color: isMoreFocused ? Theme.focusKeyRing : (drawerRoot.quickGridExpanded ? Theme.accent2 : Theme.glassBorder)

                            Text {
                                anchors.centerIn: parent
                                text: drawerRoot.quickGridExpanded
                                    ? "Show Fewer Controls  \u25b4"
                                    : ("More Quick Controls (+" + drawerRoot.hiddenRowTileCount + ")  \u25be")
                                color: drawerRoot.quickGridExpanded ? Theme.accent2 : Theme.fg2
                                font.family: Theme.fontFamily
                                font.pixelSize: Math.round(11.5 * drawerRoot.uiScale)
                                font.weight: Font.Bold
                            }

                            MouseArea {
                                id: moreMa
                                anchors.fill: parent
                                hoverEnabled: true
                                cursorShape: Qt.PointingHandCursor
                                onClicked: {
                                    drawerRoot.quickGridExpanded = !drawerRoot.quickGridExpanded
                                    drawerRoot.sfxConfirm()
                                }
                            }
                        }

                        // SYSTEM VOLUME & AUDIO (3 Sliders + Per-App Sound Levels)
                        Text {
                            text: "SYSTEM VOLUME & AUDIO"
                            color: drawerRoot.sectionTitleColor
                            font.family: Theme.fontFamily
                            font.pixelSize: Math.round(11.5 * drawerRoot.uiScale)
                            font.weight: Font.Bold
                            font.letterSpacing: 1.4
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
                                readonly property bool isFoc: !drawerRoot.customizeOpen && drawerRoot.activeTab === 0 && drawerRoot.focusedIndex === (drawerRoot.extraOffsetStart + modelData.idx)
                                Layout.fillWidth: true
                                Layout.preferredHeight: Math.round(38 * drawerRoot.uiScale)
                                radius: Math.round(10 * drawerRoot.uiScale)
                                color: isFoc ? Theme.withAlpha(Theme.accent2, 0.12) : "transparent"
                                border.width: isFoc ? 1.5 : 0
                                border.color: Theme.focusKeyRing

                                // Exact web .guide-row horizontal layout matching Chromium range input with accent-color: var(--accent2)
                                RowLayout {
                                    anchors.fill: parent
                                    anchors.leftMargin: isFoc ? Math.round(8 * drawerRoot.uiScale) : 0
                                    anchors.rightMargin: isFoc ? Math.round(8 * drawerRoot.uiScale) : 0
                                    spacing: Math.round(12 * drawerRoot.uiScale)

                                    Text {
                                        Layout.fillWidth: true
                                        text: sliderCard.modelData.title
                                        color: Theme.fg
                                        font.family: Theme.fontFamily
                                        font.pixelSize: Math.round(13.5 * drawerRoot.uiScale)
                                        font.weight: Font.Medium
                                        elide: Text.ElideRight
                                    }

                                    Item {
                                        id: sliderTrackWrap
                                        Layout.preferredWidth: Math.round(152 * drawerRoot.uiScale)
                                        Layout.preferredHeight: Math.round(22 * drawerRoot.uiScale)

                                        readonly property real pct01: Math.max(0, Math.min(100, sliderCard.modelData.val)) / 100.0

                                        // Bright unfilled track matching native web range slider
                                        Rectangle {
                                            anchors.verticalCenter: parent.verticalCenter
                                            width: parent.width
                                            height: Math.round(6 * drawerRoot.uiScale)
                                            radius: height / 2
                                            color: "#e2e8f0"

                                            // Solid violet/accent2 filled left portion matching accent-color: var(--accent2)
                                            Rectangle {
                                                width: parent.width * sliderTrackWrap.pct01
                                                height: parent.height
                                                radius: height / 2
                                                color: Theme.accent2
                                            }
                                        }

                                        // Solid accent2 circular thumb matching web range input
                                        Rectangle {
                                            anchors.verticalCenter: parent.verticalCenter
                                            width: Math.round((sliderCard.isFoc ? 17 : 15) * drawerRoot.uiScale)
                                            height: width
                                            radius: width / 2
                                            x: Math.max(0, Math.min(parent.width - width, (parent.width - width) * sliderTrackWrap.pct01))
                                            color: Theme.accent2
                                            border.width: sliderCard.isFoc ? 2 : 0
                                            border.color: "#ffffff"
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

                                    Text {
                                        Layout.preferredWidth: Math.round(42 * drawerRoot.uiScale)
                                        horizontalAlignment: Text.AlignRight
                                        text: sliderCard.modelData.val + "%"
                                        color: Theme.fg
                                        font.family: Theme.fontFamily
                                        font.pixelSize: Math.round(13.5 * drawerRoot.uiScale)
                                        font.weight: Font.DemiBold
                                    }
                                }
                            }
                        }

                        // Expandable Per-App Sound Levels Accordion (.guide-app-mixer)
                        Rectangle {
                            Layout.fillWidth: true
                            Layout.preferredHeight: drawerRoot.perAppAudioExpanded
                                                    ? Math.round(perAppCol.implicitHeight + 18 * drawerRoot.uiScale)
                                                    : Math.round(42 * drawerRoot.uiScale)
                            radius: Math.round(12 * drawerRoot.uiScale)
                            color: Qt.rgba(1, 1, 1, Theme.isLight ? 0.06 : 0.04)
                            border.width: 1
                            border.color: Theme.glassBorder
                            clip: true

                            ColumnLayout {
                                id: perAppCol
                                anchors.left: parent.left
                                anchors.right: parent.right
                                anchors.top: parent.top
                                anchors.margins: Math.round(10 * drawerRoot.uiScale)
                                spacing: Math.round(8 * drawerRoot.uiScale)

                                RowLayout {
                                    Layout.fillWidth: true
                                    spacing: Math.round(8 * drawerRoot.uiScale)

                                    Text {
                                        Layout.fillWidth: true
                                        text: "Per-App Sound Levels (" + (drawerRoot.appAudioStreams ? drawerRoot.appAudioStreams.length : 0) + ")  " + (drawerRoot.perAppAudioExpanded ? "▴" : "▾")
                                        color: Theme.fg
                                        font.family: Theme.fontFamily
                                        font.pixelSize: Math.round(12 * drawerRoot.uiScale)
                                        font.weight: Font.DemiBold
                                        MouseArea {
                                            anchors.fill: parent
                                            cursorShape: Qt.PointingHandCursor
                                            onClicked: {
                                                drawerRoot.perAppAudioExpanded = !drawerRoot.perAppAudioExpanded
                                                if (drawerRoot.perAppAudioExpanded) drawerRoot.refreshAppAudioRequested()
                                            }
                                        }
                                    }

                                    Rectangle {
                                        visible: drawerRoot.perAppAudioExpanded
                                        Layout.preferredWidth: Math.round(62 * drawerRoot.uiScale)
                                        Layout.preferredHeight: Math.round(24 * drawerRoot.uiScale)
                                        radius: Math.round(7 * drawerRoot.uiScale)
                                        color: Theme.glass
                                        border.width: 1
                                        border.color: Theme.glassBorder
                                        Text { anchors.centerIn: parent; text: "Refresh"; color: Theme.accent; font.pixelSize: Math.round(10.5 * drawerRoot.uiScale); font.weight: Font.Bold }
                                        MouseArea { anchors.fill: parent; cursorShape: Qt.PointingHandCursor; onClicked: drawerRoot.refreshAppAudioRequested() }
                                    }
                                }

                                Text {
                                    visible: drawerRoot.perAppAudioExpanded && (!drawerRoot.appAudioStreams || drawerRoot.appAudioStreams.length === 0)
                                    text: "No active app audio streams playing right now."
                                    color: Theme.fg2
                                    font.family: Theme.fontFamily
                                    font.pixelSize: Math.round(11.5 * drawerRoot.uiScale)
                                }

                                Repeater {
                                    model: drawerRoot.perAppAudioExpanded ? drawerRoot.appAudioStreams : []
                                    delegate: ColumnLayout {
                                        required property var modelData
                                        readonly property int sVol: Number(modelData.volume !== undefined ? modelData.volume : 100)
                                        readonly property bool sMuted: Boolean(modelData.muted)
                                        Layout.fillWidth: true
                                        spacing: Math.round(4 * drawerRoot.uiScale)

                                        RowLayout {
                                            Layout.fillWidth: true
                                            spacing: Math.round(8 * drawerRoot.uiScale)
                                            Text {
                                                Layout.fillWidth: true
                                                text: String(modelData.name || modelData.app || "Audio Stream")
                                                color: Theme.fg
                                                font.family: Theme.fontFamily
                                                font.pixelSize: Math.round(11.5 * drawerRoot.uiScale)
                                                font.weight: Font.DemiBold
                                                elide: Text.ElideRight
                                            }
                                            Text {
                                                text: sMuted ? "Muted" : (sVol + "%")
                                                color: sMuted ? "#f87171" : Theme.accent
                                                font.pixelSize: Math.round(11 * drawerRoot.uiScale)
                                                font.weight: Font.Bold
                                            }
                                            Rectangle {
                                                Layout.preferredWidth: Math.round(26 * drawerRoot.uiScale)
                                                Layout.preferredHeight: Math.round(22 * drawerRoot.uiScale)
                                                radius: Math.round(6 * drawerRoot.uiScale)
                                                color: sMuted ? Qt.rgba(239/255, 68/255, 68/255, 0.25) : Theme.glass
                                                border.width: 1
                                                border.color: sMuted ? "#f87171" : Theme.glassBorder
                                                VectorIcon {
                                                    anchors.centerIn: parent
                                                    width: Math.round(13 * drawerRoot.uiScale)
                                                    height: width
                                                    iconName: sMuted ? "volume_mute" : "volume"
                                                    color: sMuted ? "#f87171" : Theme.fg
                                                }
                                                MouseArea {
                                                    anchors.fill: parent
                                                    cursorShape: Qt.PointingHandCursor
                                                    onClicked: drawerRoot.toggleAppAudioMuteRequested(String(modelData.id !== undefined ? modelData.id : ""), !sMuted)
                                                }
                                            }
                                        }

                                        Item {
                                            Layout.fillWidth: true
                                            Layout.preferredHeight: Math.round(14 * drawerRoot.uiScale)
                                            Rectangle {
                                                anchors.verticalCenter: parent.verticalCenter
                                                width: parent.width
                                                height: Math.round(5 * drawerRoot.uiScale)
                                                radius: height / 2
                                                color: Qt.rgba(0, 0, 0, 0.35)
                                                Rectangle {
                                                    width: Math.max(height, parent.width * Math.max(0, Math.min(100, sVol)) / 100.0)
                                                    height: parent.height
                                                    radius: height / 2
                                                    color: sMuted ? "#f87171" : Theme.accent
                                                }
                                            }
                                            MouseArea {
                                                anchors.fill: parent
                                                cursorShape: Qt.PointingHandCursor
                                                function setStreamX(mx) {
                                                    var pct = Math.max(0, Math.min(100, Math.round((mx / Math.max(1, width)) * 100)))
                                                    drawerRoot.setAppAudioVolumeRequested(String(modelData.id !== undefined ? modelData.id : ""), pct)
                                                }
                                                onPressed: function(mouse) { setStreamX(mouse.x) }
                                                onPositionChanged: function(mouse) { if (pressed) setStreamX(mouse.x) }
                                            }
                                        }
                                    }
                                }
                            }
                        }

                        // BACK-PADDLE MOUSE MODE (3 Web Shell pills)
                        Text {
                            text: "BACK-PADDLE MOUSE MODE"
                            color: drawerRoot.sectionTitleColor
                            font.family: Theme.fontFamily
                            font.pixelSize: Math.round(11.5 * drawerRoot.uiScale)
                            font.weight: Font.Bold
                            font.letterSpacing: 1.4
                        }

                        RowLayout {
                            Layout.fillWidth: true
                            spacing: Math.round(6 * drawerRoot.uiScale)

                            Repeater {
                                model: [
                                    { id: "hold", label: "Hold Back Paddle" },
                                    { id: "toggle", label: "Toggle Switch" },
                                    { id: "modifier", label: "Select + Stick" }
                                ]
                                delegate: Rectangle {
                                    required property var modelData
                                    readonly property bool activeMode: drawerRoot.backPaddleMode === modelData.id
                                    Layout.fillWidth: true
                                    Layout.preferredHeight: Math.round(36 * drawerRoot.uiScale)
                                    radius: Math.round(10 * drawerRoot.uiScale)
                                    color: activeMode ? Theme.withAlpha(Theme.accent, 0.22) : Theme.glass
                                    border.width: activeMode ? 2 : 1
                                    border.color: activeMode ? Theme.accent : Theme.glassBorder

                                    Text {
                                        anchors.centerIn: parent
                                        width: parent.width - Math.round(8 * drawerRoot.uiScale)
                                        horizontalAlignment: Text.AlignHCenter
                                        text: modelData.label
                                        color: activeMode ? Theme.accent : Theme.fg
                                        font.family: Theme.fontFamily
                                        font.pixelSize: Math.round(10.5 * drawerRoot.uiScale)
                                        font.weight: activeMode ? Font.Bold : Font.DemiBold
                                        elide: Text.ElideRight
                                    }

                                    MouseArea {
                                        anchors.fill: parent
                                        cursorShape: Qt.PointingHandCursor
                                        onClicked: drawerRoot.setBackPaddleModeRequested(modelData.id)
                                    }
                                }
                            }
                        }

                        // LAUNCHER NAVIGATION
                        Text {
                            text: "LAUNCHER NAVIGATION"
                            color: drawerRoot.sectionTitleColor
                            font.family: Theme.fontFamily
                            font.pixelSize: Math.round(11.5 * drawerRoot.uiScale)
                            font.weight: Font.Bold
                            font.letterSpacing: 1.4
                        }

                        Rectangle {
                            readonly property bool isBtnFocused: !drawerRoot.customizeOpen && drawerRoot.activeTab === 0 && drawerRoot.focusedIndex === drawerRoot.extraOffsetStart + 3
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
                            readonly property bool isBtnFocused: !drawerRoot.customizeOpen && drawerRoot.activeTab === 0 && drawerRoot.focusedIndex === drawerRoot.extraOffsetStart + 4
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
                                color: "#090c12"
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
                    }

                    // ================= TAB 1: SYSTEM & TELEMETRY =================
                    ColumnLayout {
                        visible: !drawerRoot.customizeOpen && drawerRoot.activeTab === 1
                        Layout.fillWidth: true
                        spacing: Math.round(12 * drawerRoot.uiScale)

                        // QUICK GUIDE BAR WIDTH SLIDER (240px - 760px)
                        Text {
                            text: "QUICK GUIDE BAR WIDTH"
                            color: drawerRoot.sectionTitleColor
                            font.family: Theme.fontFamily
                            font.pixelSize: Math.round(11.5 * drawerRoot.uiScale)
                            font.weight: Font.Bold
                            font.letterSpacing: 1.4
                        }

                        Rectangle {
                            readonly property bool isWidthFoc: drawerRoot.activeTab === 1 && drawerRoot.focusedIndex === 0
                            Layout.fillWidth: true
                            Layout.preferredHeight: Math.round(62 * drawerRoot.uiScale)
                            radius: Math.round(12 * drawerRoot.uiScale)
                            color: Qt.rgba(1, 1, 1, Theme.isLight ? 0.06 : 0.045)
                            border.width: isWidthFoc ? 2 : 1
                            border.color: isWidthFoc ? Theme.focusKeyRing : Theme.glassBorder

                            ColumnLayout {
                                anchors.fill: parent
                                anchors.margins: Math.round(10 * drawerRoot.uiScale)
                                spacing: Math.round(6 * drawerRoot.uiScale)

                                RowLayout {
                                    Layout.fillWidth: true
                                    Text {
                                        text: "Drawer Width"
                                        color: Theme.fg
                                        font.family: Theme.fontFamily
                                        font.pixelSize: Math.round(12 * drawerRoot.uiScale)
                                        font.weight: Font.DemiBold
                                    }
                                    Item { Layout.fillWidth: true }
                                    Text {
                                        text: drawerRoot.clampedDrawerW + " px"
                                        color: Theme.accent
                                        font.family: Theme.fontFamily
                                        font.pixelSize: Math.round(12 * drawerRoot.uiScale)
                                        font.weight: Font.Bold
                                    }
                                    Rectangle {
                                        Layout.preferredWidth: Math.round(48 * drawerRoot.uiScale)
                                        Layout.preferredHeight: Math.round(22 * drawerRoot.uiScale)
                                        radius: Math.round(6 * drawerRoot.uiScale)
                                        color: Theme.glass
                                        border.width: 1
                                        border.color: Theme.glassBorder
                                        Text { anchors.centerIn: parent; text: "Reset"; color: Theme.fg2; font.pixelSize: Math.round(10 * drawerRoot.uiScale); font.weight: Font.DemiBold }
                                        MouseArea { anchors.fill: parent; cursorShape: Qt.PointingHandCursor; onClicked: drawerRoot.setDrawerWidthRequested(380) }
                                    }
                                }

                                Item {
                                    Layout.fillWidth: true
                                    Layout.preferredHeight: Math.round(14 * drawerRoot.uiScale)
                                    Rectangle {
                                        anchors.verticalCenter: parent.verticalCenter
                                        width: parent.width
                                        height: Math.round(6 * drawerRoot.uiScale)
                                        radius: height / 2
                                        color: Qt.rgba(0, 0, 0, 0.35)
                                        Rectangle {
                                            width: Math.max(height, parent.width * ((drawerRoot.clampedDrawerW - 240) / 520.0))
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
                                        function applyWidth(mx) {
                                            var raw = 240 + Math.round((mx / Math.max(1, width)) * 520)
                                            var snapped = Math.max(240, Math.min(760, Math.round(raw / 20) * 20))
                                            drawerRoot.setDrawerWidthRequested(snapped)
                                        }
                                        onPressed: function(mouse) { applyWidth(mouse.x) }
                                        onPositionChanged: function(mouse) { if (pressed) applyWidth(mouse.x) }
                                    }
                                }
                            }
                        }

                        // LIVE PERFORMANCE TELEMETRY
                        RowLayout {
                            Layout.fillWidth: true
                            Text {
                                Layout.fillWidth: true
                                text: "LIVE PERFORMANCE TELEMETRY"
                                color: drawerRoot.sectionTitleColor
                                font.family: Theme.fontFamily
                                font.pixelSize: Math.round(11.5 * drawerRoot.uiScale)
                                font.weight: Font.Bold
                                font.letterSpacing: 1.4
                            }
                            Text {
                                text: drawerRoot.appRunning && drawerRoot.runningTitle ? drawerRoot.runningTitle : "System Idle"
                                color: drawerRoot.appRunning ? Theme.ok : Theme.fg2
                                font.family: Theme.fontFamily
                                font.pixelSize: Math.round(11 * drawerRoot.uiScale)
                                font.weight: Font.DemiBold
                                elide: Text.ElideRight
                            }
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

                        // IN-GAME & FLOATING OVERLAY
                        Text {
                            text: "IN-GAME & FLOATING OVERLAY"
                            color: drawerRoot.sectionTitleColor
                            font.family: Theme.fontFamily
                            font.pixelSize: Math.round(11.5 * drawerRoot.uiScale)
                            font.weight: Font.Bold
                            font.letterSpacing: 1.4
                        }

                        // Toggle 1: Floating System HUD Bar
                        Rectangle {
                            readonly property bool isRowFoc: drawerRoot.activeTab === 1 && drawerRoot.focusedIndex === 1
                            Layout.fillWidth: true
                            Layout.preferredHeight: Math.round(46 * drawerRoot.uiScale)
                            radius: Math.round(11 * drawerRoot.uiScale)
                            color: isRowFoc ? Theme.withAlpha(Theme.accent, 0.14) : Theme.glass
                            border.width: isRowFoc ? 2 : 1
                            border.color: isRowFoc ? Theme.focusKeyRing : Theme.glassBorder

                            RowLayout {
                                anchors.fill: parent
                                anchors.leftMargin: Math.round(14 * drawerRoot.uiScale)
                                anchors.rightMargin: Math.round(14 * drawerRoot.uiScale)
                                Text { Layout.fillWidth: true; text: "Floating System HUD Bar"; color: Theme.fg; font.family: Theme.fontFamily; font.pixelSize: Math.round(12.5 * drawerRoot.uiScale); font.weight: Font.DemiBold }
                                Text { text: drawerRoot.fpsHudEnabled ? "ON" : "OFF"; color: drawerRoot.fpsHudEnabled ? Theme.ok : Theme.fg2; font.family: Theme.fontFamily; font.pixelSize: Math.round(12 * drawerRoot.uiScale); font.weight: Font.Bold }
                            }
                            MouseArea { anchors.fill: parent; cursorShape: Qt.PointingHandCursor; onClicked: drawerRoot.toggleFpsHudRequested() }
                        }

                        // Toggle 2: MangoHud In-Game FPS
                        Rectangle {
                            readonly property bool isRowFoc: drawerRoot.activeTab === 1 && drawerRoot.focusedIndex === 2
                            Layout.fillWidth: true
                            Layout.preferredHeight: Math.round(52 * drawerRoot.uiScale)
                            radius: Math.round(11 * drawerRoot.uiScale)
                            color: isRowFoc ? Theme.withAlpha(Theme.accent, 0.14) : Theme.glass
                            border.width: isRowFoc ? 2 : 1
                            border.color: isRowFoc ? Theme.focusKeyRing : Theme.glassBorder

                            RowLayout {
                                anchors.fill: parent
                                anchors.leftMargin: Math.round(14 * drawerRoot.uiScale)
                                anchors.rightMargin: Math.round(14 * drawerRoot.uiScale)
                                ColumnLayout {
                                    Layout.fillWidth: true
                                    spacing: 1
                                    Text { text: "MangoHud In-Game FPS"; color: Theme.fg; font.family: Theme.fontFamily; font.pixelSize: Math.round(12.5 * drawerRoot.uiScale); font.weight: Font.DemiBold }
                                    Text { text: "Injected automatically into newly launched games"; color: Theme.fg2; font.family: Theme.fontFamily; font.pixelSize: Math.round(10.5 * drawerRoot.uiScale) }
                                }
                                Text { text: drawerRoot.mangohudEnabled ? "ON" : "OFF"; color: drawerRoot.mangohudEnabled ? Theme.ok : Theme.fg2; font.family: Theme.fontFamily; font.pixelSize: Math.round(12 * drawerRoot.uiScale); font.weight: Font.Bold }
                            }
                            MouseArea { anchors.fill: parent; cursorShape: Qt.PointingHandCursor; onClicked: drawerRoot.setMangohudRequested(!drawerRoot.mangohudEnabled) }
                        }

                        // Overlay Placement (6 positions)
                        GridLayout {
                            Layout.fillWidth: true
                            columns: 3
                            columnSpacing: Math.round(6 * drawerRoot.uiScale)
                            rowSpacing: Math.round(6 * drawerRoot.uiScale)

                            Repeater {
                                model: [
                                    { id: "top-left", label: "Top Left" },
                                    { id: "top-center", label: "Top Center" },
                                    { id: "top-right", label: "Top Right" },
                                    { id: "bottom-left", label: "Bottom Left" },
                                    { id: "bottom-center", label: "Bottom Center" },
                                    { id: "bottom-right", label: "Bottom Right" }
                                ]
                                delegate: Rectangle {
                                    required property var modelData
                                    readonly property bool activePos: drawerRoot.perfHudPosition === modelData.id
                                    Layout.fillWidth: true
                                    Layout.preferredHeight: Math.round(32 * drawerRoot.uiScale)
                                    radius: Math.round(8 * drawerRoot.uiScale)
                                    color: activePos ? Theme.withAlpha(Theme.accent, 0.22) : Theme.glass
                                    border.width: activePos ? 2 : 1
                                    border.color: activePos ? Theme.accent : Theme.glassBorder
                                    Text {
                                        anchors.centerIn: parent
                                        text: modelData.label
                                        color: activePos ? Theme.accent : Theme.fg2
                                        font.family: Theme.fontFamily
                                        font.pixelSize: Math.round(10.5 * drawerRoot.uiScale)
                                        font.weight: activePos ? Font.Bold : Font.Medium
                                    }
                                    MouseArea { anchors.fill: parent; cursorShape: Qt.PointingHandCursor; onClicked: drawerRoot.setPerfHudPositionRequested(modelData.id) }
                                }
                            }
                        }

                        // HUD Density (FPS Only / Compact / Detailed)
                        RowLayout {
                            Layout.fillWidth: true
                            spacing: Math.round(6 * drawerRoot.uiScale)

                            Repeater {
                                model: [
                                    { id: "fps", label: "FPS Only" },
                                    { id: "compact", label: "Compact" },
                                    { id: "detailed", label: "Detailed" }
                                ]
                                delegate: Rectangle {
                                    required property var modelData
                                    readonly property bool activeLvl: drawerRoot.perfHudLevelName === modelData.id
                                    Layout.fillWidth: true
                                    Layout.preferredHeight: Math.round(34 * drawerRoot.uiScale)
                                    radius: Math.round(9 * drawerRoot.uiScale)
                                    color: activeLvl ? Theme.withAlpha(Theme.accent, 0.22) : Theme.glass
                                    border.width: activeLvl ? 2 : 1
                                    border.color: activeLvl ? Theme.accent : Theme.glassBorder
                                    Text {
                                        anchors.centerIn: parent
                                        text: modelData.label
                                        color: activeLvl ? Theme.accent : Theme.fg
                                        font.family: Theme.fontFamily
                                        font.pixelSize: Math.round(11 * drawerRoot.uiScale)
                                        font.weight: activeLvl ? Font.Bold : Font.DemiBold
                                    }
                                    MouseArea { anchors.fill: parent; cursorShape: Qt.PointingHandCursor; onClicked: drawerRoot.setPerfHudLevelRequested(modelData.id) }
                                }
                            }
                        }

                        // SYSTEM UPDATES
                        Text {
                            text: "SYSTEM UPDATES"
                            color: drawerRoot.sectionTitleColor
                            font.family: Theme.fontFamily
                            font.pixelSize: Math.round(11.5 * drawerRoot.uiScale)
                            font.weight: Font.Bold
                            font.letterSpacing: 1.4
                        }

                        Rectangle {
                            readonly property bool isUpdFoc: drawerRoot.activeTab === 1 && drawerRoot.focusedIndex === 4
                            Layout.fillWidth: true
                            Layout.preferredHeight: Math.round(updCol.implicitHeight + 22 * drawerRoot.uiScale)
                            radius: Math.round(12 * drawerRoot.uiScale)
                            color: Theme.glass
                            border.width: isUpdFoc ? 2 : 1
                            border.color: isUpdFoc ? Theme.focusKeyRing : Theme.glassBorder

                            ColumnLayout {
                                id: updCol
                                anchors.left: parent.left
                                anchors.right: parent.right
                                anchors.top: parent.top
                                anchors.margins: Math.round(12 * drawerRoot.uiScale)
                                spacing: Math.round(8 * drawerRoot.uiScale)

                                RowLayout {
                                    Layout.fillWidth: true
                                    Text {
                                        Layout.fillWidth: true
                                        text: "Native Shell  ·  v" + drawerRoot.versionText
                                        color: Theme.fg
                                        font.family: Theme.fontFamily
                                        font.pixelSize: Math.round(13 * drawerRoot.uiScale)
                                        font.weight: Font.Bold
                                    }
                                    Text {
                                        visible: drawerRoot.updateBusy
                                        text: drawerRoot.updateProgressPct + "%"
                                        color: Theme.accent
                                        font.pixelSize: Math.round(12 * drawerRoot.uiScale)
                                        font.weight: Font.Bold
                                    }
                                }

                                // Live Update Progress Bar
                                Rectangle {
                                    visible: drawerRoot.updateBusy
                                    Layout.fillWidth: true
                                    Layout.preferredHeight: Math.round(6 * drawerRoot.uiScale)
                                    radius: height / 2
                                    color: Qt.rgba(0, 0, 0, 0.35)
                                    Rectangle {
                                        width: Math.max(height, parent.width * Math.max(4, Math.min(100, drawerRoot.updateProgressPct)) / 100.0)
                                        height: parent.height
                                        radius: height / 2
                                        gradient: Gradient {
                                            orientation: Gradient.Horizontal
                                            GradientStop { position: 0.0; color: "#8be7ff" }
                                            GradientStop { position: 1.0; color: Theme.accent2 }
                                        }
                                    }
                                }

                                Text {
                                    visible: drawerRoot.updateStatusText.length > 0
                                    Layout.fillWidth: true
                                    text: drawerRoot.updateStatusText
                                    color: Theme.fg2
                                    font.family: Theme.fontFamily
                                    font.pixelSize: Math.round(11.5 * drawerRoot.uiScale)
                                    wrapMode: Text.WordWrap
                                }

                                RowLayout {
                                    Layout.fillWidth: true
                                    spacing: Math.round(8 * drawerRoot.uiScale)

                                    Rectangle {
                                        Layout.fillWidth: true
                                        Layout.preferredHeight: Math.round(36 * drawerRoot.uiScale)
                                        radius: Math.round(9 * drawerRoot.uiScale)
                                        gradient: Gradient {
                                            orientation: Gradient.Horizontal
                                            GradientStop { position: 0.0; color: "#8be7ff" }
                                            GradientStop { position: 1.0; color: Theme.accent2 }
                                        }
                                        Text {
                                            anchors.centerIn: parent
                                            text: drawerRoot.updateButtonLabel
                                            color: "#090c12"
                                            font.family: Theme.fontFamily
                                            font.pixelSize: Math.round(12 * drawerRoot.uiScale)
                                            font.weight: Font.Bold
                                        }
                                        MouseArea {
                                            anchors.fill: parent
                                            cursorShape: Qt.PointingHandCursor
                                            onClicked: drawerRoot.checkOrInstallUpdateRequested()
                                        }
                                    }

                                    Rectangle {
                                        Layout.preferredWidth: Math.round(88 * drawerRoot.uiScale)
                                        Layout.preferredHeight: Math.round(36 * drawerRoot.uiScale)
                                        radius: Math.round(9 * drawerRoot.uiScale)
                                        color: Theme.glass
                                        border.width: 1
                                        border.color: Theme.glassBorder
                                        Text {
                                            anchors.centerIn: parent
                                            text: "Re-check"
                                            color: Theme.fg
                                            font.family: Theme.fontFamily
                                            font.pixelSize: Math.round(11.5 * drawerRoot.uiScale)
                                            font.weight: Font.DemiBold
                                        }
                                        MouseArea {
                                            anchors.fill: parent
                                            cursorShape: Qt.PointingHandCursor
                                            onClicked: drawerRoot.recheckUpdatesRequested()
                                        }
                                    }
                                }
                            }
                        }

                        RowLayout {
                            Layout.fillWidth: true
                            spacing: Math.round(8 * drawerRoot.uiScale)

                            Rectangle {
                                Layout.fillWidth: true
                                Layout.preferredHeight: Math.round(38 * drawerRoot.uiScale)
                                radius: Math.round(10 * drawerRoot.uiScale)
                                color: drawerRoot.forceNativeOnBoot ? Theme.withAlpha(Theme.accent, 0.18) : Theme.glass
                                border.width: 1
                                border.color: drawerRoot.forceNativeOnBoot ? Theme.accent : Theme.glassBorder
                                Text {
                                    anchors.centerIn: parent
                                    text: "Force Native on Boot: " + (drawerRoot.forceNativeOnBoot ? "On" : "Off")
                                    color: drawerRoot.forceNativeOnBoot ? Theme.accent : Theme.fg
                                    font.family: Theme.fontFamily
                                    font.pixelSize: Math.round(11.5 * drawerRoot.uiScale)
                                    font.weight: Font.DemiBold
                                }
                                MouseArea { anchors.fill: parent; cursorShape: Qt.PointingHandCursor; onClicked: drawerRoot.toggleForceNativeRequested() }
                            }

                            Rectangle {
                                Layout.preferredWidth: Math.round(112 * drawerRoot.uiScale)
                                Layout.preferredHeight: Math.round(38 * drawerRoot.uiScale)
                                radius: Math.round(10 * drawerRoot.uiScale)
                                color: Theme.glass
                                border.width: 1
                                border.color: Theme.glassBorder
                                Text { anchors.centerIn: parent; text: "Diagnostics"; color: Theme.fg; font.family: Theme.fontFamily; font.pixelSize: Math.round(11.5 * drawerRoot.uiScale); font.weight: Font.DemiBold }
                                MouseArea { anchors.fill: parent; cursorShape: Qt.PointingHandCursor; onClicked: drawerRoot.openDiagnosticsRequested() }
                            }
                        }

                        Rectangle {
                            readonly property bool isWebFoc: drawerRoot.activeTab === 1 && drawerRoot.focusedIndex === 5
                            Layout.fillWidth: true
                            Layout.preferredHeight: Math.round(38 * drawerRoot.uiScale)
                            radius: Math.round(10 * drawerRoot.uiScale)
                            color: Theme.glass
                            border.width: isWebFoc ? 2 : 1
                            border.color: isWebFoc ? Theme.focusKeyRing : Theme.glassBorder
                            Text { anchors.centerIn: parent; text: "Switch Back to Old Version"; color: Theme.fg2; font.family: Theme.fontFamily; font.pixelSize: Math.round(11.5 * drawerRoot.uiScale); font.weight: Font.DemiBold }
                            MouseArea { anchors.fill: parent; cursorShape: Qt.PointingHandCursor; onClicked: drawerRoot.switchLegacyRequested() }
                        }
                    }

                    // ================= TAB 2: TASKS =================
                    ColumnLayout {
                        visible: !drawerRoot.customizeOpen && drawerRoot.activeTab === 2
                        Layout.fillWidth: true
                        spacing: Math.round(10 * drawerRoot.uiScale)

                        RowLayout {
                            Layout.fillWidth: true
                            Text {
                                Layout.fillWidth: true
                                text: "ACTIVE BACKGROUND WINDOWS & PROCESSES"
                                color: drawerRoot.sectionTitleColor
                                font.family: Theme.fontFamily
                                font.pixelSize: Math.round(11 * drawerRoot.uiScale)
                                font.weight: Font.Bold
                                font.letterSpacing: 1.2
                                elide: Text.ElideRight
                            }
                            Rectangle {
                                Layout.preferredWidth: Math.round(66 * drawerRoot.uiScale)
                                Layout.preferredHeight: Math.round(24 * drawerRoot.uiScale)
                                radius: Math.round(7 * drawerRoot.uiScale)
                                color: Theme.glass
                                border.width: 1
                                border.color: Theme.glassBorder
                                Text { anchors.centerIn: parent; text: "Refresh"; color: Theme.accent; font.pixelSize: Math.round(10.5 * drawerRoot.uiScale); font.weight: Font.Bold }
                                MouseArea { anchors.fill: parent; cursorShape: Qt.PointingHandCursor; onClicked: drawerRoot.rescanLibraryRequested() }
                            }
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
                                required property var modelData
                                required property int index
                                Layout.fillWidth: true
                                Layout.preferredHeight: Math.round(74 * drawerRoot.uiScale)
                                radius: Math.round(12 * drawerRoot.uiScale)
                                color: Theme.glass
                                border.width: 1
                                border.color: Theme.glassBorder

                                RowLayout {
                                    anchors.fill: parent
                                    anchors.margins: Math.round(12 * drawerRoot.uiScale)
                                    spacing: Math.round(10 * drawerRoot.uiScale)

                                    ColumnLayout {
                                        Layout.fillWidth: true
                                        spacing: 2
                                        Text {
                                            Layout.fillWidth: true
                                            text: String(modelData.title || "Running App")
                                            color: Theme.fg
                                            font.family: Theme.fontFamily
                                            font.pixelSize: Math.round(13.5 * drawerRoot.uiScale)
                                            font.weight: Font.Bold
                                            elide: Text.ElideRight
                                        }
                                        Text {
                                            text: String(modelData.source || "Active") + (Number(modelData.pid || 0) > 0 ? ("  ·  PID " + modelData.pid) : "")
                                            color: Theme.fg2
                                            font.family: Theme.fontFamily
                                            font.pixelSize: Math.round(11 * drawerRoot.uiScale)
                                        }
                                    }

                                    Rectangle {
                                        readonly property bool focFocus: drawerRoot.activeTab === 2 && drawerRoot.focusedIndex === (index * 2)
                                        Layout.preferredWidth: Math.round(68 * drawerRoot.uiScale)
                                        Layout.preferredHeight: Math.round(32 * drawerRoot.uiScale)
                                        radius: Math.round(9 * drawerRoot.uiScale)
                                        color: Theme.withAlpha(Theme.accent, 0.22)
                                        border.width: focFocus ? 2 : 1
                                        border.color: focFocus ? Theme.focusKeyRing : Theme.accent
                                        Text { anchors.centerIn: parent; text: "Focus"; color: Theme.accent; font.family: Theme.fontFamily; font.pixelSize: Math.round(12 * drawerRoot.uiScale); font.weight: Font.Bold }
                                        MouseArea {
                                            anchors.fill: parent
                                            cursorShape: Qt.PointingHandCursor
                                            onClicked: drawerRoot.focusTaskRequested(String(modelData.id || ""), String(modelData.title || ""), Number(modelData.pid || 0))
                                        }
                                    }

                                    Rectangle {
                                        readonly property bool focStop: drawerRoot.activeTab === 2 && drawerRoot.focusedIndex === (index * 2 + 1)
                                        Layout.preferredWidth: Math.round(66 * drawerRoot.uiScale)
                                        Layout.preferredHeight: Math.round(32 * drawerRoot.uiScale)
                                        radius: Math.round(9 * drawerRoot.uiScale)
                                        color: Qt.rgba(239/255, 68/255, 68/255, 0.22)
                                        border.width: focStop ? 2 : 1
                                        border.color: focStop ? "#ffffff" : "#f87171"
                                        Text { anchors.centerIn: parent; text: "Close"; color: "#fecaca"; font.family: Theme.fontFamily; font.pixelSize: Math.round(12 * drawerRoot.uiScale); font.weight: Font.Bold }
                                        MouseArea {
                                            anchors.fill: parent
                                            cursorShape: Qt.PointingHandCursor
                                            onClicked: drawerRoot.terminateTaskRequested(String(modelData.id || ""), String(modelData.title || ""), Number(modelData.pid || 0))
                                        }
                                    }
                                }
                            }
                        }
                    }

                    // ================= TAB 3: ALERTS =================
                    ColumnLayout {
                        visible: !drawerRoot.customizeOpen && drawerRoot.activeTab === 3
                        Layout.fillWidth: true
                        spacing: Math.round(10 * drawerRoot.uiScale)

                        RowLayout {
                            Layout.fillWidth: true
                            spacing: Math.round(6 * drawerRoot.uiScale)
                            Text {
                                Layout.fillWidth: true
                                text: "DESKTOP NOTIFICATION CENTER"
                                color: drawerRoot.sectionTitleColor
                                font.family: Theme.fontFamily
                                font.pixelSize: Math.round(11 * drawerRoot.uiScale)
                                font.weight: Font.Bold
                                font.letterSpacing: 1.2
                                elide: Text.ElideRight
                            }
                            Rectangle {
                                Layout.preferredWidth: Math.round(74 * drawerRoot.uiScale)
                                Layout.preferredHeight: Math.round(26 * drawerRoot.uiScale)
                                radius: Math.round(7 * drawerRoot.uiScale)
                                color: Theme.glass
                                border.width: (drawerRoot.activeTab === 3 && drawerRoot.focusedIndex === 0) ? 2 : 1
                                border.color: (drawerRoot.activeTab === 3 && drawerRoot.focusedIndex === 0) ? Theme.focusKeyRing : Theme.glassBorder
                                Text { anchors.centerIn: parent; text: "Test Alert"; color: Theme.accent; font.pixelSize: Math.round(10.5 * drawerRoot.uiScale); font.weight: Font.Bold }
                                MouseArea { anchors.fill: parent; cursorShape: Qt.PointingHandCursor; onClicked: drawerRoot.testAlertRequested() }
                            }
                            Rectangle {
                                Layout.preferredWidth: Math.round(68 * drawerRoot.uiScale)
                                Layout.preferredHeight: Math.round(26 * drawerRoot.uiScale)
                                radius: Math.round(7 * drawerRoot.uiScale)
                                color: Theme.glass
                                border.width: (drawerRoot.activeTab === 3 && drawerRoot.focusedIndex === 1) ? 2 : 1
                                border.color: (drawerRoot.activeTab === 3 && drawerRoot.focusedIndex === 1) ? Theme.focusKeyRing : Theme.glassBorder
                                Text { anchors.centerIn: parent; text: "Clear All"; color: Theme.fg; font.pixelSize: Math.round(10.5 * drawerRoot.uiScale); font.weight: Font.DemiBold }
                                MouseArea { anchors.fill: parent; cursorShape: Qt.PointingHandCursor; onClicked: drawerRoot.clearAlertsRequested() }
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
                                text: "No recent system notifications."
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
                                Layout.preferredHeight: Math.round(60 * drawerRoot.uiScale)
                                radius: Math.round(12 * drawerRoot.uiScale)
                                color: Theme.glass
                                border.width: 1
                                border.color: Theme.glassBorder

                                ColumnLayout {
                                    anchors.fill: parent
                                    anchors.margins: Math.round(10 * drawerRoot.uiScale)
                                    spacing: 2
                                    Text {
                                        Layout.fillWidth: true
                                        text: String(modelData.title || "")
                                        color: Theme.fg
                                        font.family: Theme.fontFamily
                                        font.pixelSize: Math.round(12.5 * drawerRoot.uiScale)
                                        font.weight: Font.DemiBold
                                        elide: Text.ElideRight
                                    }
                                    Text {
                                        text: String(modelData.time || "")
                                        color: Theme.fg2
                                        font.family: Theme.fontFamily
                                        font.pixelSize: Math.round(10.5 * drawerRoot.uiScale)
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
