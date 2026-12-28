import QtQuick
import QtQuick.Layouts
import tokens 1.0

// Exact 1:1 visual port of Web UI Settings 2 (.s2-shell, styles.css lines 3540-3749)
// Matches user screenshot: 8 exact Web UI categories on left sidebar, Cyan-to-Violet gradient active pill,
// bottom footer buttons, and full-width rounded cards with soft purple chevron action buttons / steppers / readouts.
Item {
    id: settingsModal
    property bool open: false
    property int activeCategory: 0
    property bool sidebarFocused: true
    property int cardIndex: 0
    property string versionText: "0.9.16"
    property string updateButtonLabel: "Check Updates"
    property bool fpsHudEnabled: false
    property bool backendConnected: false
    property int backupCount: 0
    property var runningTasks: []
    property var audioConfig: ({})
    property int systemVolume: 75
    property string guideSide: "right"
    property int guideWidth: 380
    property real uiScale: 1.0

    signal closeRequested()
    signal openDiagnosticsRequested()
    signal launchTestOverlayRequested()
    signal switchToLegacyRequested()
    signal checkOrInstallUpdateRequested()
    signal rescanLibraryRequested()
    signal saveBackupRequested()
    signal restoreBackupRequested()
    signal toggleFpsHudRequested()
    signal cycleHudPosRequested()
    signal setSystemVolumeRequested(int vol)
    signal previewSfxRequested(string preset)
    signal previewSplashSoundRequested(string preset)
    signal focusTaskRequested(string itemId, string title, int pid)
    signal terminateTaskRequested(string itemId, string title, int pid)
    signal updateSettingRequested(string key, var value)
    signal sfxMove()
    signal sfxConfirm()

    // Exact 8 Web UI Settings categories (matching screenshot order 1:1)
    readonly property var categories: [
        { id: "desktop", label: "Desktop & System", sub: "Native Wayland/X11 session, updates, backups, shell mode, and power" },
        { id: "controls", label: "Controls", sub: "Quick Guide shortcuts, drawer placement, and gamepad navigation" },
        { id: "display", label: "Display", sub: "Theme palette, accent colors, splash style, HUD, and top bar widgets" },
        { id: "audio", label: "Audio", sub: "System volume, UI sound effects, startup splash chime, and theme music" },
        { id: "layout", label: "Layout", sub: "Card dimensions, spacing, corners, focus zoom, and dimming" },
        { id: "libraries", label: "Libraries", sub: "Steam, GOG, Epic, Flatpak scanning and shelf visibility" },
        { id: "tasks", label: "Running Tasks", sub: "Switch to or force-stop active games and background apps" },
        { id: "developer", label: "Developer", sub: "System diagnostics, Wayland overlay test, and backend inspection" }
    ]

    readonly property var themeOptions: ["dark", "midnight", "black", "light"]
    readonly property var accentPresets: ["#6ee7ff", "#38bdf8", "#a855f7", "#22c55e", "#f59e0b", "#f43f5e"]
    readonly property var highlightPresets: ["#a855f7", "#6366f1", "#ec4899", "#06b6d4", "#10b981", "#f97316"]
    readonly property var sfxPresets: ["glass", "crisp", "wood", "minimal"]
    readonly property var splashPresets: ["ps1", "ps2", "ps3", "ps5", "switch", "xbox", "dreamcast", "gamecube", "gba", "n64"]
    readonly property var splashStyles: ["bloom", "lines", "orbit", "random"]

    function cardsForCategory(cat) {
        var ac = audioConfig || ({})
        var sfxOn = ac.enableSfx !== false
        var sfxVolPct = Math.round((ac.sfxVolume !== undefined ? Number(ac.sfxVolume) : 0.55) * 100)
        var sfxPreset = String(ac.sfxPreset || "glass")
        var musOn = ac.enableMusic !== false
        var musVolPct = Math.round((ac.musicVolume !== undefined ? Number(ac.musicVolume) : 0.35) * 100)
        var splashSoundOn = ac.splashSoundEnabled !== false
        var splashSoundPreset = String(ac.splashSoundPreset || "ps1")
        var splashStyle = String(ac.splashStyle || "bloom")

        if (cat === 0) {
            // Desktop & System (exact screenshot structure!)
            return [
                { key: "__update", label: "System Update", desc: "Installed: v" + versionText + " · Repository: LocalEClown/BuildSlateOS-rebuild", val: updateButtonLabel, type: "action", style: "purple" },
                { key: "__installed_info", label: "Installed & Previous Version", desc: "Native Qt6/QML Shell (/opt/buildslate-de) · Your settings in ~/.config are never modified by updates.", val: "Installed v" + versionText, type: "info" },
                { key: "__legacy", label: "Switch to Web Shell", desc: "Currently running: Native Qt6/QML Shell. Switch back to the legacy Web Shell if needed.", val: "Switch to Web Shell", type: "action", style: "gradient" },
                { key: "__backups_info", label: "Settings Folder & Backups", desc: "All settings, session preferences, media, and tokens are stored in ~/.config/buildslate-de.", val: backupCount > 0 ? (backupCount + " backups saved") : "Ready", type: "info" },
                { key: "__save_backup", label: "Save Settings Backup Now", desc: "Save a manual checkpoint of your current theme, layout, and library settings", val: "Save Backup Now", type: "action", style: "purple" },
                { key: "__restore_backup", label: "Restore Latest Backup", desc: "Restore the most recently saved settings checkpoint", val: "Restore Backup", type: "action", style: "purple" },
                { key: "__token_info", label: "Session Token & Secret Files", desc: "Every local API call requires a random per-session token with owner-only (600) permissions.", val: backendConnected ? "Local Token Active" : "Offline Fallback", type: "info" },
                { key: "__diag", label: "Desktop & System Diagnostics", desc: "Inspect Qt6, Wayland, GPU, compositor, and overlay self-check results", val: "Open Diagnostics", type: "action", style: "purple" }
            ]
        }
        if (cat === 1) {
            // Controls
            return [
                { key: "__guide_hotkey", label: "Quick Guide Shortcut", desc: "Tap the Windows / Super key, controller Guide button, Alt+Home, or G to open Quick Guide anywhere.", val: "Win / Super / Guide", type: "info" },
                { key: "guideSide", label: "Quick Guide Drawer Side", desc: "Choose whether Quick Guide slides in from the right or left edge", val: guideSide === "left" ? "Left" : "Right", raw: guideSide, type: "enum", opts: ["right", "left"] },
                { key: "guideWidth", label: "Quick Guide Drawer Width", desc: "Horizontal width of the Quick Guide panel (default 380 px)", val: guideWidth + " px", raw: guideWidth, type: "range", min: 280, max: 680, step: 20 },
                { key: "__nav_hint", label: "Controller Navigation", desc: "D-Pad / Stick moves cards · A opens Game Details · LB / RB switches tabs · B opens Guide / goes back", val: "Active", type: "info" }
            ]
        }
        if (cat === 2) {
            // Display
            return [
                { key: "theme", label: "Color Theme", desc: "Switch between Dark, Midnight, Pure Black, and Light palettes", val: Theme.themeName, type: "enum", opts: themeOptions },
                { key: "accentColor", label: "Accent Color", desc: "Primary highlight used on focus rings, icons, and gradients", val: String(Theme.accent), type: "enum", opts: accentPresets },
                { key: "highlightColor", label: "Highlight Color", desc: "Secondary gradient color for pills, guide drawer, and buttons", val: String(Theme.accent2), type: "enum", opts: highlightPresets },
                { key: "background.dimmer", label: "Backdrop Dimmer", desc: "Darkness of the vignette scrim behind the game carousel", val: Math.round(Theme.bgDim * 100) + "%", raw: Math.round(Theme.bgDim * 100), type: "range", min: 10, max: 85, step: 5 },
                { key: "splashStyle", label: "Splash Screen Animation", desc: "Startup animation style shown when BuildSlateOS launches", val: splashStyle, type: "enum", opts: splashStyles },
                { key: "__hud_toggle", label: "Floating Performance HUD", desc: "Show live FPS, CPU, GPU, and temperature pill", val: fpsHudEnabled ? "On" : "Off", type: "action", style: "purple" },
                { key: "__hud_pos", label: "HUD Screen Corner", desc: "Cycle placement around top or bottom screen edges", val: Theme.perfHudPosition, type: "action", style: "purple" },
                { key: "widgets.showClock", label: "Top Bar Clock", desc: "Display current time in the top-right corner", val: Theme.showClock ? "On" : "Off", raw: Theme.showClock, type: "bool" },
                { key: "widgets.showDate", label: "Top Bar Date", desc: "Display weekday and date next to the clock", val: Theme.showDate ? "On" : "Off", raw: Theme.showDate, type: "bool" },
                { key: "widgets.showStatusIcons", label: "Status Badges", desc: "Show Controller, Wi-Fi, and Bluetooth status tiles", val: Theme.showStatusIcons ? "On" : "Off", raw: Theme.showStatusIcons, type: "bool" }
            ]
        }
        if (cat === 3) {
            // Audio
            return [
                { key: "__sys_vol", label: "Master System Volume", desc: "Adjust PipeWire / PulseAudio master output volume", val: systemVolume + "%", raw: systemVolume, type: "sysvol", min: 0, max: 100, step: 5 },
                { key: "audio.enableSfx", label: "UI Navigation Sound Effects", desc: "Play subtle focus, confirm, and back audio cues in the native shell", val: sfxOn ? "On" : "Off", raw: sfxOn, type: "bool" },
                { key: "audio.sfxPreset", label: "UI Sound Effect Style", desc: "Choose Glass, Crisp, Wood, or Minimal synthesized UI clicks (plays preview)", val: sfxPreset, type: "sfxPreset", opts: sfxPresets },
                { key: "audio.sfxVolume", label: "Launcher SFX Volume", desc: "Volume level for menu navigation and confirm sounds", val: sfxVolPct + "%", raw: sfxVolPct, type: "pctFloat", min: 0, max: 100, step: 5 },
                { key: "splashSoundEnabled", label: "Startup Splash Sound", desc: "Play console-inspired startup chime during the BuildSlateOS splash screen", val: splashSoundOn ? "On" : "Off", raw: splashSoundOn, type: "bool" },
                { key: "splashSoundPreset", label: "Splash Startup Chime Preset", desc: "Choose startup jingle preset (plays instant preview on change)", val: splashSoundPreset.toUpperCase(), raw: splashSoundPreset, type: "splashPreset", opts: splashPresets },
                { key: "audio.enableMusic", label: "Game Theme Music", desc: "Enable ambient theme music toggle on game details and quick controls", val: musOn ? "On" : "Off", raw: musOn, type: "bool" },
                { key: "audio.musicVolume", label: "Launcher Music Volume", desc: "Preferred playback volume for game theme tracks", val: musVolPct + "%", raw: musVolPct, type: "pctFloat", min: 0, max: 100, step: 5 }
            ]
        }
        if (cat === 4) {
            // Layout
            return [
                { key: "layout.cardBaseHeight", label: "Card Base Height", desc: "Vertical size of game tiles at 1080p (default 344 px)", val: Theme.cardHeight + " px", raw: Theme.cardHeight, type: "range", min: 260, max: 440, step: 12 },
                { key: "layout.cardGap", label: "Card Spacing", desc: "Horizontal gap between tiles in the centered carousel (default 28 px)", val: Theme.cardGap + " px", raw: Theme.cardGap, type: "range", min: 14, max: 52, step: 4 },
                { key: "layout.cardRadius", label: "Card Corner Radius", desc: "Rounded corner radius on box art (default 16 px)", val: Theme.cardRadius + " px", raw: Theme.cardRadius, type: "range", min: 0, max: 28, step: 2 },
                { key: "cards.focusScale", label: "Focused Card Scale", desc: "Zoom multiplier on the centered active card (default 1.15x)", val: Theme.focusScale.toFixed(2) + "x", raw: Theme.focusScale, type: "floatRange", min: 1.06, max: 1.26, step: 0.02 },
                { key: "cards.focusGlow", label: "Focus Halo Glow Spread", desc: "Outer cyan-violet halo glow size around the centered focused card", val: Theme.focusGlow + " px", raw: Theme.focusGlow, type: "range", min: 0, max: 60, step: 4 },
                { key: "cards.unfocusedDim", label: "Unfocused Card Brightness", desc: "Opacity level of non-focused neighboring cards (lower = stronger center pop)", val: Math.round(Theme.unfocusedDim * 100) + "%", raw: Math.round(Theme.unfocusedDim * 100), type: "pctFloat", min: 30, max: 95, step: 5 },
                { key: "playtimeOnCards", label: "Playtime Under Cards", desc: "Show compact playtime readout below each game cover", val: Theme.playtimeOnCards ? "On" : "Off", raw: Theme.playtimeOnCards, type: "bool" },
                { key: "showHeroMeta", label: "Hero Metadata Line", desc: "Show source and playtime directly below the focused game logo", val: Theme.showHeroMeta ? "On" : "Off", raw: Theme.showHeroMeta, type: "bool" }
            ]
        }
        if (cat === 5) {
            // Libraries
            return [
                { key: "__rescan", label: "Rescan Game Library", desc: "Refresh Steam, GOG, Epic, Emulators, Flatpak, and custom entries now", val: "Rescan Now", type: "action", style: "purple" },
                { key: "showStorefrontUninstalled", label: "Show Uninstalled Storefront Games", desc: "Include non-installed Steam/GOG/Epic titles in your shelves", val: "Toggle", raw: false, type: "bool" },
                { key: "hideFavoritesInRecent", label: "Hide Favorites in Recent Tab", desc: "Keep favorited games strictly inside the Favorites tab", val: "Toggle", raw: false, type: "bool" }
            ]
        }
        if (cat === 6) {
            // Running Tasks
            if (!runningTasks || runningTasks.length === 0) {
                return [
                    { key: "__no_tasks", label: "No Active Games or Apps", desc: "Launch any game or app from the Home carousel and it will appear here for quick focus or force-stop.", val: "Idle", type: "info" }
                ]
            }
            var out = []
            for (var ti = 0; ti < runningTasks.length; ti++) {
                var t = runningTasks[ti]
                out.push({
                    key: "__task_stop",
                    label: String(t.title || "Running App"),
                    desc: "Source: " + String(t.source || "Active") + (t.pid ? (" · PID " + t.pid) : "") + " — Click or press A to stop",
                    val: "Force Stop",
                    type: "taskStop",
                    taskId: String(t.id || ""),
                    taskTitle: String(t.title || ""),
                    taskPid: Number(t.pid || 0),
                    style: "purple"
                })
            }
            return out
        }
        // Developer (cat === 7)
        return [
            { key: "__diag", label: "System Self-Check Diagnostics", desc: "Run full Qt6, Wayland, GPU, audio, and environment verification suite", val: "Open Self-Check", type: "action", style: "purple" },
            { key: "__test_overlay", label: "Test Wayland Layer-Shell Overlay", desc: "Launch buildslate-overlay-host for 10 seconds to verify top-layer rendering", val: "Launch Test", type: "action", style: "purple" },
            { key: "__backend_info", label: "Loopback Backend Connection", desc: "Live HTTP + SSE connection to launcher.py daemon", val: backendConnected ? "Connected" : "Offline", type: "info" },
            { key: "__legacy", label: "Fallback Web Shell", desc: "Switch immediately to the legacy web-based shell without losing settings", val: "Switch to Web Shell", type: "action", style: "gradient" }
        ]
    }

    function adjustCard(row, delta) {
        if (!row || row.type === "info") return
        if (row.type === "bool") {
            sfxConfirm()
            updateSettingRequested(row.key, !row.raw)
            return
        }
        if (row.type === "enum") {
            var curVal = row.raw !== undefined ? row.raw : row.val
            var idx = row.opts.indexOf(curVal)
            if (idx < 0) idx = 0
            var nxt = row.opts[(idx + delta + row.opts.length) % row.opts.length]
            sfxMove()
            updateSettingRequested(row.key, nxt)
            return
        }
        if (row.type === "sfxPreset") {
            var sIdx = row.opts.indexOf(row.val)
            if (sIdx < 0) sIdx = 0
            var sNxt = row.opts[(sIdx + delta + row.opts.length) % row.opts.length]
            updateSettingRequested(row.key, sNxt)
            previewSfxRequested(sNxt)
            return
        }
        if (row.type === "splashPreset") {
            var spIdx = row.opts.indexOf(row.raw)
            if (spIdx < 0) spIdx = 0
            var spNxt = row.opts[(spIdx + delta + row.opts.length) % row.opts.length]
            updateSettingRequested(row.key, spNxt)
            previewSplashSoundRequested(spNxt)
            return
        }
        if (row.type === "range") {
            var nv = Math.max(row.min, Math.min(row.max, row.raw + delta * row.step))
            sfxMove()
            updateSettingRequested(row.key, nv)
            return
        }
        if (row.type === "pctFloat") {
            var pv = Math.max(row.min, Math.min(row.max, row.raw + delta * row.step))
            sfxMove()
            updateSettingRequested(row.key, Math.round(pv) / 100.0)
            return
        }
        if (row.type === "sysvol") {
            var sv = Math.max(row.min, Math.min(row.max, row.raw + delta * row.step))
            sfxMove()
            setSystemVolumeRequested(sv)
            return
        }
        if (row.type === "floatRange") {
            var fv = Math.max(row.min, Math.min(row.max, Math.round((row.raw + delta * row.step) * 100) / 100))
            sfxMove()
            updateSettingRequested(row.key, fv)
            return
        }
        if (row.type === "taskStop") {
            sfxConfirm()
            terminateTaskRequested(row.taskId, row.taskTitle, row.taskPid)
            return
        }
        if (row.type === "action") {
            sfxConfirm()
            if (row.key === "__hud_toggle") toggleFpsHudRequested()
            else if (row.key === "__hud_pos") cycleHudPosRequested()
            else if (row.key === "__update") checkOrInstallUpdateRequested()
            else if (row.key === "__rescan") rescanLibraryRequested()
            else if (row.key === "__save_backup") saveBackupRequested()
            else if (row.key === "__restore_backup") restoreBackupRequested()
            else if (row.key === "__diag") openDiagnosticsRequested()
            else if (row.key === "__test_overlay") launchTestOverlayRequested()
            else if (row.key === "__legacy") switchToLegacyRequested()
        }
    }

    function switchCategory(delta) {
        activeCategory = (activeCategory + delta + categories.length) % categories.length
        cardIndex = 0
        sfxMove()
    }

    function moveVertical(delta) {
        if (sidebarFocused) {
            activeCategory = (activeCategory + delta + categories.length) % categories.length
            cardIndex = 0
            sfxMove()
        } else {
            var rows = cardsForCategory(activeCategory)
            if (rows.length > 0) {
                cardIndex = (cardIndex + delta + rows.length) % rows.length
                sfxMove()
            }
        }
    }

    function moveHorizontal(delta) {
        if (sidebarFocused) {
            if (delta > 0) {
                sidebarFocused = false
                cardIndex = 0
                sfxMove()
            }
        } else {
            var rows = cardsForCategory(activeCategory)
            var row = (cardIndex >= 0 && cardIndex < rows.length) ? rows[cardIndex] : null
            if (delta < 0 && (!row || row.type === "action" || row.type === "info" || row.type === "taskStop")) {
                sidebarFocused = true
                sfxMove()
                return
            }
            if (row && row.type !== "action" && row.type !== "info" && row.type !== "taskStop") {
                adjustCard(row, delta)
            }
        }
    }

    function triggerFocused() {
        if (sidebarFocused) {
            sidebarFocused = false
            cardIndex = 0
            sfxConfirm()
            return
        }
        var rows = cardsForCategory(activeCategory)
        if (cardIndex >= 0 && cardIndex < rows.length) {
            adjustCard(rows[cardIndex], 1)
        }
    }

    function handleBack() {
        if (!sidebarFocused) {
            sidebarFocused = true
            sfxMove()
        } else {
            closeRequested()
        }
    }

    anchors.fill: parent
    visible: open || opacity > 0.01
    opacity: open ? 1.0 : 0.0
    z: 94
    Behavior on opacity { NumberAnimation { duration: 190; easing.type: Easing.OutCubic } }

    Rectangle {
        anchors.fill: parent
        color: Qt.rgba(4/255, 6/255, 12/255, 0.72)
        MouseArea {
            anchors.fill: parent
            enabled: settingsModal.open
            onClicked: settingsModal.closeRequested()
        }
    }

    // .s2-shell (90% x 88%, radius 20, 268px sidebar + 1fr main)
    Rectangle {
        anchors.centerIn: parent
        width: Math.min(Math.round(parent.width * 0.90), Math.round(1480 * settingsModal.uiScale))
        height: Math.min(Math.round(parent.height * 0.88), Math.round(920 * settingsModal.uiScale))
        radius: Math.round(20 * settingsModal.uiScale)
        color: Theme.isLight ? Theme.panelSolid : "#0f121c"
        border.width: 1
        border.color: Theme.isLight ? Theme.glassBorder : Qt.rgba(1, 1, 1, 0.12)
        clip: true

        MouseArea { anchors.fill: parent }

        RowLayout {
            anchors.fill: parent
            spacing: 0

            // ==================== LEFT SIDEBAR (.s2-sidebar) ====================
            Rectangle {
                Layout.preferredWidth: Math.round(268 * settingsModal.uiScale)
                Layout.fillHeight: true
                color: Theme.isLight ? Theme.bg2 : "#0c0f18"

                Rectangle {
                    anchors.right: parent.right
                    anchors.top: parent.top
                    anchors.bottom: parent.bottom
                    width: 1
                    color: Theme.glassBorder
                }

                ColumnLayout {
                    anchors.fill: parent
                    anchors.margins: Math.round(16 * settingsModal.uiScale)
                    spacing: Math.round(12 * settingsModal.uiScale)

                    // .s2-brand ("Settings" + "v0.9.16")
                    RowLayout {
                        Layout.fillWidth: true
                        Layout.leftMargin: Math.round(8 * settingsModal.uiScale)
                        Layout.rightMargin: Math.round(8 * settingsModal.uiScale)
                        Layout.topMargin: Math.round(2 * settingsModal.uiScale)

                        Text {
                            text: "Settings"
                            color: Theme.fg
                            font.family: Theme.fontFamily
                            font.pixelSize: Math.round(21 * settingsModal.uiScale)
                            font.weight: Font.Bold
                        }
                        Item { Layout.fillWidth: true }
                        Text {
                            text: "v" + settingsModal.versionText
                            color: Theme.fg2
                            font.family: Theme.fontFamily
                            font.pixelSize: Math.round(12 * settingsModal.uiScale)
                            font.weight: Font.DemiBold
                        }
                    }

                    // .s2-nav (8 exact Web UI categories)
                    ColumnLayout {
                        Layout.fillWidth: true
                        spacing: Math.round(4 * settingsModal.uiScale)

                        Repeater {
                            model: settingsModal.categories
                            delegate: Item {
                                id: navRow
                                required property var modelData
                                required property int index
                                readonly property bool isAct: settingsModal.activeCategory === index
                                readonly property bool isGrad: isAct

                                Layout.fillWidth: true
                                Layout.preferredHeight: Math.round(40 * settingsModal.uiScale)

                                // Soft purple underglow behind active Cyan-Violet pill (matches screenshot!)
                                Rectangle {
                                    visible: navRow.isGrad
                                    anchors.fill: parent
                                    anchors.topMargin: Math.round(4 * settingsModal.uiScale)
                                    anchors.bottomMargin: -Math.round(5 * settingsModal.uiScale)
                                    radius: Math.round(12 * settingsModal.uiScale)
                                    color: Theme.withAlpha(Theme.accent2, 0.28)
                                }

                                Rectangle {
                                    anchors.fill: parent
                                    radius: Math.round(11 * settingsModal.uiScale)
                                    color: navRow.isGrad ? Theme.accent : (navMa.containsMouse ? Theme.glass : "transparent")
                                    gradient: navRow.isGrad ? navActiveGrad : null
                                    border.width: (navRow.isGrad && settingsModal.sidebarFocused) ? 2 : 0
                                    border.color: Theme.fg

                                    Gradient {
                                        id: navActiveGrad
                                        orientation: Gradient.Horizontal
                                        GradientStop { position: 0.0; color: "#8be7ff" }
                                        GradientStop { position: 0.55; color: "#98a9fc" }
                                        GradientStop { position: 1.0; color: Theme.accent2 }
                                    }

                                    Text {
                                        anchors.verticalCenter: parent.verticalCenter
                                        anchors.left: parent.left
                                        anchors.leftMargin: Math.round(14 * settingsModal.uiScale)
                                        text: navRow.modelData.label
                                        color: navRow.isGrad ? "#090c12" : Theme.fg2
                                        font.family: Theme.fontFamily
                                        font.pixelSize: Math.round(14 * settingsModal.uiScale)
                                        font.weight: navRow.isGrad ? Font.Bold : Font.DemiBold
                                    }

                                    MouseArea {
                                        id: navMa
                                        anchors.fill: parent
                                        hoverEnabled: true
                                        cursorShape: Qt.PointingHandCursor
                                        onClicked: {
                                            settingsModal.activeCategory = navRow.index
                                            settingsModal.sidebarFocused = false
                                            settingsModal.cardIndex = 0
                                            settingsModal.sfxMove()
                                        }
                                    }
                                }
                            }
                        }
                    }

                    Item { Layout.fillHeight: true }

                    // .s2-sidebar-foot (2 exact footer buttons matching screenshot)
                    Rectangle {
                        Layout.fillWidth: true
                        Layout.preferredHeight: 1
                        color: Theme.glassBorder
                    }

                    Rectangle {
                        Layout.fillWidth: true
                        Layout.preferredHeight: Math.round(40 * settingsModal.uiScale)
                        radius: Math.round(10 * settingsModal.uiScale)
                        color: swMa.containsMouse ? Theme.glassHover : Theme.glass
                        border.width: 1
                        border.color: swMa.containsMouse ? Theme.accent : Theme.glassBorder

                        Text {
                            anchors.centerIn: parent
                            text: "Switch to Web Shell"
                            color: Theme.fg
                            font.family: Theme.fontFamily
                            font.pixelSize: Math.round(13 * settingsModal.uiScale)
                            font.weight: Font.DemiBold
                        }
                        MouseArea {
                            id: swMa
                            anchors.fill: parent
                            hoverEnabled: true
                            cursorShape: Qt.PointingHandCursor
                            onClicked: settingsModal.switchToLegacyRequested()
                        }
                    }

                    Rectangle {
                        Layout.fillWidth: true
                        Layout.preferredHeight: Math.round(40 * settingsModal.uiScale)
                        radius: Math.round(10 * settingsModal.uiScale)
                        color: clMa.containsMouse ? Theme.glassHover : Theme.glass
                        border.width: 1
                        border.color: clMa.containsMouse ? Theme.accent : Theme.glassBorder

                        Text {
                            anchors.centerIn: parent
                            text: "Close (B)"
                            color: Theme.fg
                            font.family: Theme.fontFamily
                            font.pixelSize: Math.round(13 * settingsModal.uiScale)
                            font.weight: Font.DemiBold
                        }
                        MouseArea {
                            id: clMa
                            anchors.fill: parent
                            hoverEnabled: true
                            cursorShape: Qt.PointingHandCursor
                            onClicked: settingsModal.closeRequested()
                        }
                    }
                }
            }

            // ==================== RIGHT CONTENT PANE (.s2-main) ====================
            ColumnLayout {
                Layout.fillWidth: true
                Layout.fillHeight: true
                Layout.margins: Math.round(26 * settingsModal.uiScale)
                spacing: Math.round(14 * settingsModal.uiScale)

                // .s2-main-head
                RowLayout {
                    Layout.fillWidth: true
                    spacing: Math.round(16 * settingsModal.uiScale)

                    ColumnLayout {
                        Layout.fillWidth: true
                        spacing: Math.round(4 * settingsModal.uiScale)
                        Text {
                            text: settingsModal.categories[settingsModal.activeCategory].label
                            color: Theme.fg
                            font.family: Theme.fontFamily
                            font.pixelSize: Math.round(24 * settingsModal.uiScale)
                            font.weight: Font.Bold
                        }
                        Text {
                            Layout.fillWidth: true
                            text: settingsModal.categories[settingsModal.activeCategory].sub
                            color: Theme.fg2
                            font.family: Theme.fontFamily
                            font.pixelSize: Math.round(13 * settingsModal.uiScale)
                            elide: Text.ElideRight
                        }
                    }

                    Text {
                        Layout.alignment: Qt.AlignTop
                        text: "A: Edit / Select · Left: Categories · LB/RB: Tab · B: Close"
                        color: Theme.fg2
                        font.family: Theme.fontFamily
                        font.pixelSize: Math.round(11.5 * settingsModal.uiScale)
                    }
                }

                Rectangle {
                    Layout.fillWidth: true
                    Layout.preferredHeight: 1
                    color: Theme.glassBorder
                }

                // .s2-cards scrollable list
                Flickable {
                    Layout.fillWidth: true
                    Layout.fillHeight: true
                    contentWidth: width
                    contentHeight: cardsCol.implicitHeight + Math.round(24 * settingsModal.uiScale)
                    clip: true
                    boundsBehavior: Flickable.StopAtBounds

                    ColumnLayout {
                        id: cardsCol
                        width: parent.width - Math.round(6 * settingsModal.uiScale)
                        spacing: Math.round(10 * settingsModal.uiScale)

                        Repeater {
                            model: settingsModal.cardsForCategory(settingsModal.activeCategory)
                            delegate: Rectangle {
                                id: s2Card
                                required property var modelData
                                required property int index
                                readonly property bool isCardFoc: !settingsModal.sidebarFocused && settingsModal.cardIndex === index
                                readonly property string rowType: String(modelData.type || "action")
                                readonly property string btnStyle: String(modelData.style || "")
                                readonly property bool isStepper: rowType === "enum" || rowType === "range" || rowType === "floatRange" || rowType === "pctFloat" || rowType === "sysvol" || rowType === "sfxPreset" || rowType === "splashPreset"

                                Layout.fillWidth: true
                                Layout.preferredHeight: Math.round(74 * settingsModal.uiScale)
                                radius: Math.round(14 * settingsModal.uiScale)
                                color: isCardFoc
                                       ? Theme.withAlpha(Theme.accent, 0.11)
                                       : (Theme.isLight ? Qt.rgba(15/255, 23/255, 42/255, 0.04) : Qt.rgba(1, 1, 1, 0.036))
                                border.width: isCardFoc ? 2 : 1
                                border.color: isCardFoc ? Theme.accent : (Theme.isLight ? Theme.glassBorder : Qt.rgba(1, 1, 1, 0.095))

                                RowLayout {
                                    anchors.fill: parent
                                    anchors.leftMargin: Math.round(20 * settingsModal.uiScale)
                                    anchors.rightMargin: Math.round(20 * settingsModal.uiScale)
                                    spacing: Math.round(16 * settingsModal.uiScale)

                                    ColumnLayout {
                                        Layout.fillWidth: true
                                        spacing: Math.round(3 * settingsModal.uiScale)

                                        Text {
                                            text: String(s2Card.modelData.label || "")
                                            color: Theme.fg
                                            font.family: Theme.fontFamily
                                            font.pixelSize: Math.round(15.5 * settingsModal.uiScale)
                                            font.weight: Font.DemiBold
                                            elide: Text.ElideRight
                                            Layout.fillWidth: true
                                        }
                                        Text {
                                            Layout.fillWidth: true
                                            text: String(s2Card.modelData.desc || "")
                                            color: Theme.fg2
                                            font.family: Theme.fontFamily
                                            font.pixelSize: Math.round(12.5 * settingsModal.uiScale)
                                            elide: Text.ElideRight
                                        }
                                    }

                                    // Info-only right readout (plain muted text matching screenshot!)
                                    Text {
                                        visible: s2Card.rowType === "info"
                                        text: String(s2Card.modelData.val || "")
                                        color: Theme.fg2
                                        font.family: Theme.fontFamily
                                        font.pixelSize: Math.round(13 * settingsModal.uiScale)
                                        font.weight: Font.Medium
                                    }

                                    // Stepper pill (< Value >) matching screenshot Choose Settings Backup / ranges
                                    Rectangle {
                                        visible: s2Card.isStepper
                                        Layout.preferredWidth: Math.max(Math.round(148 * settingsModal.uiScale), Math.round(stepLbl.implicitWidth + 56 * settingsModal.uiScale))
                                        Layout.preferredHeight: Math.round(36 * settingsModal.uiScale)
                                        radius: Math.round(10 * settingsModal.uiScale)
                                        color: Qt.rgba(1, 1, 1, Theme.isLight ? 0.65 : 0.06)
                                        border.width: 1
                                        border.color: s2Card.isCardFoc ? Theme.accent : Theme.glassBorder

                                        RowLayout {
                                            anchors.fill: parent
                                            anchors.leftMargin: Math.round(10 * settingsModal.uiScale)
                                            anchors.rightMargin: Math.round(10 * settingsModal.uiScale)
                                            spacing: Math.round(6 * settingsModal.uiScale)

                                            Text {
                                                text: "‹"
                                                color: Theme.fg2
                                                font.pixelSize: Math.round(16 * settingsModal.uiScale)
                                                font.weight: Font.Bold
                                                MouseArea {
                                                    anchors.fill: parent
                                                    anchors.margins: -6
                                                    cursorShape: Qt.PointingHandCursor
                                                    onClicked: settingsModal.adjustCard(s2Card.modelData, -1)
                                                }
                                            }
                                            Text {
                                                id: stepLbl
                                                Layout.fillWidth: true
                                                horizontalAlignment: Text.AlignHCenter
                                                text: String(s2Card.modelData.val || "")
                                                color: Theme.fg
                                                font.family: Theme.fontFamily
                                                font.pixelSize: Math.round(13 * settingsModal.uiScale)
                                                font.weight: Font.Bold
                                            }
                                            Text {
                                                text: "›"
                                                color: Theme.fg2
                                                font.pixelSize: Math.round(16 * settingsModal.uiScale)
                                                font.weight: Font.Bold
                                                MouseArea {
                                                    anchors.fill: parent
                                                    anchors.margins: -6
                                                    cursorShape: Qt.PointingHandCursor
                                                    onClicked: settingsModal.adjustCard(s2Card.modelData, 1)
                                                }
                                            }
                                        }
                                    }

                                    // Action / Bool Button Pill (Purple chevron chip OR Cyan-Violet Gradient CTA matching screenshot!)
                                    Rectangle {
                                        visible: s2Card.rowType !== "info" && !s2Card.isStepper
                                        readonly property bool isGradBtn: s2Card.btnStyle === "gradient"
                                        readonly property bool isBoolOn: s2Card.rowType === "bool" && Boolean(s2Card.modelData.raw)
                                        Layout.preferredWidth: Math.max(Math.round(112 * settingsModal.uiScale), Math.round(actRow.implicitWidth + 28 * settingsModal.uiScale))
                                        Layout.preferredHeight: Math.round(36 * settingsModal.uiScale)
                                        radius: Math.round(10 * settingsModal.uiScale)
                                        color: isGradBtn
                                               ? Theme.accent
                                               : (isBoolOn
                                                  ? Theme.withAlpha(Theme.accent, 0.22)
                                                  : Qt.rgba(168/255, 85/255, 247/255, 0.18))
                                        border.width: isGradBtn ? 0 : 1
                                        border.color: isBoolOn
                                                      ? Theme.accent
                                                      : Qt.rgba(168/255, 85/255, 247/255, 0.42)
                                        gradient: isGradBtn ? ctaGrad : null

                                        Gradient {
                                            id: ctaGrad
                                            orientation: Gradient.Horizontal
                                            GradientStop { position: 0.0; color: "#8be7ff" }
                                            GradientStop { position: 0.52; color: "#98a9fc" }
                                            GradientStop { position: 1.0; color: Theme.accent2 }
                                        }

                                        Row {
                                            id: actRow
                                            anchors.centerIn: parent
                                            spacing: Math.round(6 * settingsModal.uiScale)

                                            Text {
                                                anchors.verticalCenter: parent.verticalCenter
                                                text: String(s2Card.modelData.val || "")
                                                color: parent.parent.isGradBtn
                                                       ? "#090c12"
                                                       : (parent.parent.isBoolOn ? Theme.accent : "#c4b5fd")
                                                font.family: Theme.fontFamily
                                                font.pixelSize: Math.round(13 * settingsModal.uiScale)
                                                font.weight: Font.Bold
                                            }
                                            Text {
                                                visible: s2Card.rowType !== "bool"
                                                anchors.verticalCenter: parent.verticalCenter
                                                text: "›"
                                                color: parent.parent.isGradBtn ? "#090c12" : "#c4b5fd"
                                                font.pixelSize: Math.round(15 * settingsModal.uiScale)
                                                font.weight: Font.Bold
                                            }
                                        }
                                    }
                                }

                                MouseArea {
                                    anchors.fill: parent
                                    hoverEnabled: true
                                    cursorShape: s2Card.rowType === "info" ? Qt.ArrowCursor : Qt.PointingHandCursor
                                    onEntered: {
                                        settingsModal.sidebarFocused = false
                                        settingsModal.cardIndex = s2Card.index
                                    }
                                    onClicked: {
                                        settingsModal.sidebarFocused = false
                                        settingsModal.cardIndex = s2Card.index
                                        settingsModal.adjustCard(s2Card.modelData, 1)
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
