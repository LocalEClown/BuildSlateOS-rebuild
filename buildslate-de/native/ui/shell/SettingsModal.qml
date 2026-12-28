import QtQuick
import QtQuick.Layouts
import tokens 1.0

// Exact 1:1 visual & functional port of Web UI Settings 2 (.s2-shell, styles.css lines 3540-3749 & 5436-5499)
// Matches Web UI screenshot: two-tone sidebar/main pane, translucent purple active sidebar tab (white text),
// gradient-glow focused card, cyan->violet focused CTA button vs soft slate-indigo unfocused chevron pills,
// full 8-category setting coverage, smooth open/tab/focus/scroll animations.
Item {
    id: settingsModal
    property bool open: false
    property int activeCategory: 0
    property bool sidebarFocused: true
    property int cardIndex: 0
    property string versionText: "0.9.21"
    property string previousVersion: ""
    property string updateRepo: "LocalEClown/BuildSlateOS-rebuild"
    property string updateButtonLabel: "Check Updates"
    property bool forceNative: false
    property bool fpsHudEnabled: false
    property bool backendConnected: false
    property int backupCount: 0
    property var runningTasks: []
    property var audioConfig: ({})
    property var uiTokens: ({})
    property int systemVolume: 75
    property string guideSide: "right"
    property int guideWidth: 380
    property real uiScale: 1.0

    signal closeRequested()
    signal openDiagnosticsRequested()
    signal launchTestOverlayRequested()
    signal switchToLegacyRequested()
    signal checkOrInstallUpdateRequested()
    signal rollbackRequested()
    signal setForceNativeRequested(bool enabled)
    signal rescanLibraryRequested()
    signal replaySplashRequested()
    signal saveBackupRequested()
    signal restoreBackupRequested()
    signal toggleFpsHudRequested()
    signal cycleHudPosRequested()
    signal setSystemVolumeRequested(int vol)
    signal previewSfxRequested(string preset)
    signal previewSplashSoundRequested(string preset)
    signal focusTaskRequested(string itemId, string title, int pid)
    signal terminateTaskRequested(string itemId, string title, int pid)
    signal desktopToolRequested(string toolId)
    signal updateSettingRequested(string key, var value)
    signal sfxMove()
    signal sfxConfirm()

    // Exact 8 Web UI Settings categories (matching screenshot order 1:1)
    readonly property var categories: [
        { id: "desktop", label: "Desktop & System", sub: "Native Wayland/X11 session, displays, Wi-Fi, Bluetooth, audio, storage, and power" },
        { id: "controls", label: "Controls", sub: "Quick Guide shortcuts, controller input service, and gamepad navigation" },
        { id: "display", label: "Display", sub: "UI scale, theme palette, accent colors, splash style, video, HUD, and top bar widgets" },
        { id: "audio", label: "Audio", sub: "System volume, splash chimes, game theme music, and UI sound effects" },
        { id: "layout", label: "Layout", sub: "Card dimensions, spacing, corners, focus zoom, guide drawer, and dimming" },
        { id: "libraries", label: "Libraries", sub: "Steam, GOG, Epic, Flatpak scanning, linked accounts, and shelf visibility" },
        { id: "tasks", label: "Running Tasks", sub: "Switch to or force-stop active games and background apps" },
        { id: "developer", label: "Developer", sub: "Developer mode, kiosk lock, update repo, diagnostics, and Wayland overlay test" }
    ]

    readonly property var themeOptions: ["dark", "midnight", "black", "light"]
    readonly property var uiScaleOptions: [0.75, 0.80, 0.85, 0.90, 1.00, 1.10]
    readonly property var accentPresets: ["#6ee7ff", "#38bdf8", "#a855f7", "#22c55e", "#f59e0b", "#f43f5e"]
    readonly property var highlightPresets: ["#a855f7", "#6366f1", "#ec4899", "#06b6d4", "#10b981", "#f97316"]
    readonly property var sfxPresets: ["glass", "crisp", "wood", "minimal"]
    readonly property var splashPresets: ["ps1", "ps2", "ps3", "ps5", "switch", "xbox", "dreamcast", "gamecube", "gba", "n64"]
    readonly property var splashStyles: ["bloom", "lines", "orbit", "random"]
    readonly property var cardOpenAnims: ["zoom", "fade", "slide", "none"]
    readonly property var animIntensities: ["subtle", "normal", "vivid"]
    readonly property var playtimeModes: ["hidden", "focused", "all"]
    readonly property var backPaddleModes: ["hold", "toggle", "modifier"]

    function cardsForCategory(cat) {
        var ac = audioConfig || ({})
        var tk = uiTokens || ({})
        var sfxOn = ac.enableSfx !== false
        var sfxVolPct = Math.round((ac.sfxVolume !== undefined ? Number(ac.sfxVolume) : 0.55) * 100)
        var sfxPreset = String(ac.sfxPreset || "glass")
        var musOn = ac.enableMusic !== false
        var musVolPct = Math.round((ac.musicVolume !== undefined ? Number(ac.musicVolume) : 0.35) * 100)
        var splashSoundOn = ac.splashSoundEnabled !== false
        var splashSoundPreset = String(ac.splashSoundPreset || "ps1")
        var splashStyle = String(ac.splashStyle || tk.splashStyle || "bloom")

        var prevLabel = previousVersion ? ("v" + previousVersion.replace(/^v/i, "")) : "None saved yet"
        var hasPrev = previousVersion && previousVersion.length > 0
        var bkCountLabel = backupCount > 0 ? (backupCount + (backupCount === 1 ? " backup saved" : " backups saved")) : "0 backups yet"
        var bkStepperLabel = backupCount > 0 ? ("Latest (" + backupCount + ")") : "No backups saved yet"
        var updReady = updateButtonLabel.toLowerCase().indexOf("install") >= 0 || updateButtonLabel.toLowerCase().indexOf("restart") >= 0

        if (cat === 0) {
            // Desktop & System (1:1 parity with Web UI screenshot + native controls)
            return [
                { key: "__update", label: "System Update", desc: "Installed: v" + versionText + " · Repository: " + updateRepo, val: updateButtonLabel, type: "action", style: updReady ? "gradient" : "soft" },
                { key: "__installed_info", label: "Installed & Previous Version", desc: "Native Qt6/QML Shell (/opt/buildslate-de) · Previous backup: " + prevLabel + ". Your settings in ~/.config/buildslate-de are never modified by updates.", val: "Installed v" + versionText + " · Previous " + prevLabel, type: "info" },
                { key: "__rollback", label: "Roll Back to Previous Version", desc: "Installed: v" + versionText + " · Previous: " + prevLabel + " (Native Shell (/opt/buildslate-de)). A backup of your current version is saved automatically the next time you update.", val: hasPrev ? ("Roll Back to " + prevLabel) : "No Previous Version", type: "action", style: "soft" },
                { key: "__legacy", label: "Switch to Web Shell", desc: "Currently running: Native Qt6/QML Shell. Switch back to the legacy BuildSlateDE Web Shell if needed.", val: "Switch to Web Shell", type: "action", style: "cta" },
                { key: "__force_native", label: "Force Native Shell on Boot", desc: forceNative ? "ON — BuildSlateDE will boot directly into Native Shell and skip automatic Web Shell fallback." : "OFF — BuildSlateDE will automatically fall back to Web Shell if Native Shell crashes on startup.", val: forceNative ? "ON (Boot Native)" : "Off (Tap to Force)", raw: forceNative, type: "forceNative" },
                { key: "__backups_info", label: "Settings Folder & Backups", desc: "All settings, session preferences, media, and tokens are stored in ~/.config/buildslate-de. Up to 5 automatic backups are saved before changes.", val: bkCountLabel, type: "info" },
                { key: "__save_backup", label: "Save Settings Backup Now", desc: "Save a manual checkpoint of your current theme, layout, and library settings", val: "Save Backup Now", type: "action", style: "soft" },
                { key: "__choose_backup_info", label: "Choose Settings Backup", desc: "Press A then Left/Right to pick which automatic or manual settings backup to restore", val: bkStepperLabel, type: "fakeStepper" },
                { key: "__restore_backup", label: "Restore Settings Backup", desc: backupCount > 0 ? "Restore the most recently saved automatic or manual settings checkpoint." : "No saved settings backups are available yet. Press Save Backup Now above or change any setting to create one.", val: backupCount > 0 ? "Restore Latest" : "No Backups Yet", type: "action", style: "soft" },
                { key: "__token_info", label: "Session Token & Secret Files", desc: "Every local API call requires a random per-session token, and stored secret/token files are locked to owner-only (600) permissions.", val: backendConnected ? "Local Token Active" : "Offline Fallback", type: "info" },
                { key: "__dt_control", label: "Desktop Control Center", desc: "Open KDE System Settings / Desktop Control Center", val: "Open Settings", type: "desktopTool", toolId: "control_center" },
                { key: "__dt_displays", label: "Displays, Refresh Rate & HDR", desc: "Configure resolution, projector scaling, refresh rate, and multi-monitor layout", val: "Configure", type: "desktopTool", toolId: "displays" },
                { key: "__dt_wifi", label: "Wi-Fi & Network Manager", desc: "Connect to wireless networks, inspect IP status, and manage wired Ethernet", val: "Manage", type: "desktopTool", toolId: "wifi" },
                { key: "__dt_bt", label: "Bluetooth Controllers & Audio", desc: "Pair wireless gamepads, headsets, and speakers", val: "Manage", type: "desktopTool", toolId: "bluetooth" },
                { key: "__dt_audio", label: "Audio Output & Microphone Devices", desc: "Pick HDMI, projector, USB headset, or internal audio sinks", val: "Configure", type: "desktopTool", toolId: "audio" },
                { key: "__dt_storage", label: "Storage, Drives & Safe Eject", desc: "Inspect connected SSDs, SD cards, and USB drives", val: "Inspect", type: "desktopTool", toolId: "storage" },
                { key: "__dt_power", label: "Power Profile & Lock Screen PIN", desc: "Adjust performance/balanced power mode and session security", val: "Configure", type: "desktopTool", toolId: "power_profile" },
                { key: "__dt_windows", label: "Open Windows Overview (Alt+Tab)", desc: "Switch between running games, apps, and desktop windows", val: "View Tasks", type: "desktopTool", toolId: "windows" },
                { key: "__dt_lock", label: "Lock Desktop Session", desc: "Immediately lock the active BuildSlateDE desktop session", val: "Lock Now", type: "desktopTool", toolId: "lock" },
                { key: "__diag", label: "Desktop & System Diagnostics", desc: "Inspect Qt6, Wayland, GPU, compositor, and overlay self-check results", val: "Open Diagnostics", type: "action", style: "soft" }
            ]
        }
        if (cat === 1) {
            // Controls (full parity with js/app.js)
            var dpadOn = tk.dpadNav !== false
            var holdSel = String(tk.holdSelectToExit || "apps")
            var bridgeOn = tk.inAppControllerBridge !== false
            var bpMode = String(tk.backPaddleMode || "hold")
            var bpLabel = bpMode === "toggle" ? "Paddle Toggle" : (bpMode === "modifier" ? "Select + Stick" : "Hold Back Paddle")
            var cSpeed = Number(tk.virtualCursorSpeed !== undefined ? tk.virtualCursorSpeed : 14)
            return [
                { key: "__guide_hotkey", label: "Quick Guide Shortcut", desc: "Tap the Windows / Super key, controller Guide button, Alt+Home, or G to open Quick Guide anywhere.", val: "Win / Super / Guide", type: "info" },
                { key: "__diag", label: "Controller Input Service — Self-Check", desc: "Inspect uinput access, connected gamepads, and daemon health", val: "Run Self-Check", type: "action", style: "soft" },
                { key: "__dt_mapper", label: "Controller Tester & Input Mapper", desc: "Test live buttons/sticks and customize mappings (available in Web Shell)", val: "Info", type: "desktopTool", toolId: "web_feature" },
                { key: "__dt_wizard", label: "Auto-Map Controller (Guided Wizard)", desc: "Guided controller setup wizard (available in Web Shell)", val: "Info", type: "desktopTool", toolId: "web_feature" },
                { key: "gamepad.dpadNav", label: "D-Pad navigation", desc: "Use D-Pad alongside analog stick to browse shelves and menus", val: dpadOn ? "On (D-Pad + Stick)" : "Off (Stick Only)", raw: dpadOn, type: "bool" },
                { key: "gamepad.holdSelectToExit", label: "Hold Select to exit", desc: "Choose whether holding Select exits apps only or both games and apps", val: holdSel === "all" ? "Both Games & Apps" : "Apps only", raw: holdSel, type: "enum", opts: ["apps", "all"] },
                { key: "gamepad.inAppControllerBridge", label: "In-app controller bridge", desc: "Automatically map gamepad to keyboard/cursor inside desktop apps", val: bridgeOn ? "Auto (Keys + Cursor)" : "Off (Native Only)", raw: bridgeOn, type: "bool" },
                { key: "gamepad.backPaddleMode", label: "Back-paddle mouse mode activation", desc: "Choose how back paddles toggle desktop mouse cursor mode", val: bpLabel, raw: bpMode, type: "enum", opts: backPaddleModes },
                { key: "gamepad.cursorSpeed", label: "Virtual cursor speed", desc: "Pointer speed when navigating desktop windows with analog stick", val: cSpeed + " px", raw: cSpeed, type: "range", min: 4, max: 30, step: 2 },
                { key: "__nav_hint", label: "Controller Navigation", desc: "D-Pad / Stick moves cards · A opens Game Details · LB / RB switches tabs · B goes back / Guide", val: "Active", type: "info" }
            ]
        }
        if (cat === 2) {
            // Display (full parity with js/app.js)
            var uScale = Number(tk.userUiScale !== undefined ? tk.userUiScale : 1.0)
            var uScaleLabel = Math.round(uScale * 100) + "%"
            var sGreet = String(tk.splashGreetings || "random")
            var openAnim = String(tk.cardOpenAnim || "zoom")
            var animInt = String(tk.cardAnimIntensity || "normal")
            var shelfVid = String(tk.shelfVideoMode || "focused")
            var ptMode = String(tk.playtimeMode || (Theme.playtimeOnCards ? "all" : "hidden"))
            var ptLabel = ptMode === "focused" ? "Focused only" : (ptMode === "all" ? "All cards" : "Hidden")
            var bgVid = Boolean(tk.bgVideoEnabled)
            return [
                { key: "uiScale", label: "UI Scale", desc: "Global interface density scaling preference (synced with Web Shell)", val: uScaleLabel, raw: uScale, type: "enum", opts: uiScaleOptions },
                { key: "theme", label: "Color Theme", desc: "Switch between Dark, Midnight, Pure Black, and Light palettes", val: Theme.themeName, raw: Theme.themeName, type: "enum", opts: themeOptions },
                { key: "accentColor", label: "Primary Accent Color", desc: "Primary cyan/highlight used on focus rings, icons, and gradients", val: String(Theme.accent), raw: String(Theme.accent), type: "enum", opts: accentPresets },
                { key: "highlightColor", label: "Secondary Highlight Color", desc: "Secondary violet/gradient color for pills, guide drawer, and buttons", val: String(Theme.accent2), raw: String(Theme.accent2), type: "enum", opts: highlightPresets },
                { key: "background.dimmer", label: "Backdrop Dimmer", desc: "Darkness of the vignette scrim behind the game carousel", val: Math.round(Theme.bgDim * 100) + "%", raw: Math.round(Theme.bgDim * 100), type: "range", min: 10, max: 85, step: 5 },
                { key: "splashStyle", label: "Splash style", desc: "Startup animation style shown when BuildSlateOS launches", val: splashStyle, raw: splashStyle, type: "enum", opts: splashStyles },
                { key: "splashGreetings", label: "Splash greetings", desc: "Dynamic varied greetings or classic BuildSlateOS title", val: sGreet === "classic" ? "Classic" : "Dynamic", raw: sGreet, type: "enum", opts: ["random", "classic"] },
                { key: "cardOpenAnim", label: "Card open animation", desc: "Motion curve used when opening Game Details cards", val: openAnim, raw: openAnim, type: "enum", opts: cardOpenAnims },
                { key: "cardAnimIntensity", label: "Card animation intensity", desc: "Subtle, normal, or vivid spring emphasis during navigation", val: animInt, raw: animInt, type: "enum", opts: animIntensities },
                { key: "shelfVideoMode", label: "Home shelf animated video", desc: "Play animated box art on focused card only or all visible cards", val: shelfVid === "all" ? "All cards" : "Focused only", raw: shelfVid, type: "enum", opts: ["focused", "all"] },
                { key: "playtimeMode", label: "Playtime under cards", desc: "Hide, show on focused card only, or show under all game covers", val: ptLabel, raw: ptMode, type: "enum", opts: playtimeModes },
                { key: "background.video", label: "Background video", desc: "Enable ambient animated background video on the Home shelf", val: bgVid ? "On" : "Off", raw: bgVid, type: "bool" },
                { key: "__hud_toggle", label: "Floating Performance HUD", desc: "Show live FPS, CPU, GPU, and temperature pill", val: fpsHudEnabled ? "On" : "Off", type: "action", style: fpsHudEnabled ? "cta" : "soft" },
                { key: "__hud_pos", label: "HUD Screen Corner", desc: "Cycle placement around top or bottom screen edges", val: Theme.perfHudPosition, type: "action", style: "soft" },
                { key: "widgets.showClock", label: "Top Bar Clock", desc: "Display current time in the top-right corner", val: Theme.showClock ? "On" : "Off", raw: Theme.showClock, type: "bool" },
                { key: "widgets.showDate", label: "Top Bar Date", desc: "Display weekday and date next to the clock", val: Theme.showDate ? "On" : "Off", raw: Theme.showDate, type: "bool" },
                { key: "widgets.showStatusIcons", label: "Status Badges", desc: "Show Controller, Wi-Fi, and Bluetooth status tiles", val: Theme.showStatusIcons ? "On" : "Off", raw: Theme.showStatusIcons, type: "bool" }
            ]
        }
        if (cat === 3) {
            // Audio (full parity with js/app.js)
            var fadeOn = tk.musicFadeIn !== false
            var autoMus = tk.autoThemeMusic !== false
            var permMute = Boolean(tk.permanentThemeMute)
            return [
                { key: "__sys_vol", label: "Master System Volume", desc: "Adjust PipeWire / PulseAudio master output volume", val: systemVolume + "%", raw: systemVolume, type: "sysvol", min: 0, max: 100, step: 5 },
                { key: "splashSoundEnabled", label: "Splash startup sound", desc: "Play console-inspired startup chime during the BuildSlateOS splash screen", val: splashSoundOn ? "On" : "Off", raw: splashSoundOn, type: "bool" },
                { key: "splashSoundPreset", label: "Splash sound style", desc: "Choose startup jingle preset (plays instant preview on change)", val: splashSoundPreset.toUpperCase(), raw: splashSoundPreset, type: "splashPreset", opts: splashPresets },
                { key: "audio.enableMusic", label: "Game Theme Music", desc: "Enable ambient theme music on game details and quick controls", val: musOn ? "On" : "Off", raw: musOn, type: "bool" },
                { key: "audio.musicVolume", label: "Launcher Music Volume", desc: "Preferred playback volume for game theme tracks", val: musVolPct + "%", raw: musVolPct, type: "pctFloat", min: 0, max: 100, step: 5 },
                { key: "audio.musicFadeIn", label: "Card music fade-in", desc: "Smoothly fade theme tracks in when opening Game Details", val: fadeOn ? "On" : "Off", raw: fadeOn, type: "bool" },
                { key: "audio.autoThemeMusic", label: "Auto-fetch theme music", desc: "Automatically match soundtrack themes when browsing your library", val: autoMus ? "On" : "Off", raw: autoMus, type: "bool" },
                { key: "audio.permanentThemeMute", label: "Permanent theme mute", desc: "Mute all automatic game theme music across restarts", val: permMute ? "Muted" : "Off", raw: permMute, type: "bool" },
                { key: "audio.enableSfx", label: "UI navigation sounds", desc: "Play subtle focus, confirm, and back audio cues in the native shell", val: sfxOn ? "On" : "Off", raw: sfxOn, type: "bool" },
                { key: "audio.sfxPreset", label: "Sound pack", desc: "Choose Glass, Crisp, Wood, or Minimal synthesized UI clicks (plays preview)", val: sfxPreset, raw: sfxPreset, type: "sfxPreset", opts: sfxPresets },
                { key: "audio.sfxVolume", label: "Launcher SFX Volume", desc: "Volume level for menu navigation and confirm sounds", val: sfxVolPct + "%", raw: sfxVolPct, type: "pctFloat", min: 0, max: 100, step: 5 }
            ]
        }
        if (cat === 4) {
            // Layout (full parity with js/app.js + Quick Guide drawer moved here!)
            var holdA = Boolean(tk.holdAOnApps)
            var hideFav = Boolean(tk.hideFavoritesInRecent)
            var autoHide = tk.autoHideEmptyRows !== false
            var maxCards = Number(tk.maxVisibleCards !== undefined ? tk.maxVisibleCards : 11)
            var menuH = Number(tk.cardMenuHeight !== undefined ? tk.cardMenuHeight : 700)
            return [
                { key: "holdAOnApps", label: "Hold A on apps to open card", desc: "Tap A to launch apps directly; hold A to open Game Details options", val: holdA ? "On (Hold)" : "Off (Tap)", raw: holdA, type: "bool" },
                { key: "hideFavoritesInRecent", label: "Hide Favorites in Recent Tab", desc: "Keep favorited games strictly inside the Favorites tab", val: hideFav ? "Hide in Recent" : "Show Favorites", raw: hideFav, type: "bool" },
                { key: "guideSide", label: "Quick Guide Bar Position", desc: "Choose whether Quick Guide slides in from the right or left edge", val: guideSide === "left" ? "Left" : "Right (Default)", raw: guideSide, type: "enum", opts: ["right", "left"] },
                { key: "guideWidth", label: "Quick Guide Bar Width", desc: "Horizontal width of the Quick Guide panel (default 380 px)", val: guideWidth + " px", raw: guideWidth, type: "range", min: 280, max: 680, step: 20 },
                { key: "autoHideEmptyRows", label: "Auto-hide empty rows", desc: "Automatically hide top tabs and shelves with no games", val: autoHide ? "On" : "Off", raw: autoHide, type: "bool" },
                { key: "layout.cardMenuHeight", label: "Card menu height", desc: "Target height of the Game Details modal card (default 700 px)", val: menuH + " px", raw: menuH, type: "range", min: 520, max: 860, step: 20 },
                { key: "layout.maxVisibleCards", label: "Max visible cards", desc: "Limit how many tiles display per row before paginating", val: maxCards + " cards", raw: maxCards, type: "range", min: 5, max: 25, step: 2 },
                { key: "layout.cardBaseHeight", label: "Card Base Height", desc: "Vertical size of game tiles at 1080p (default 344 px)", val: Theme.cardHeight + " px", raw: Theme.cardHeight, type: "range", min: 260, max: 440, step: 12 },
                { key: "layout.cardGap", label: "Card Spacing", desc: "Horizontal gap between tiles in the centered carousel (default 28 px)", val: Theme.cardGap + " px", raw: Theme.cardGap, type: "range", min: 14, max: 52, step: 4 },
                { key: "layout.cardRadius", label: "Card Corner Radius", desc: "Rounded corner radius on box art (default 16 px)", val: Theme.cardRadius + " px", raw: Theme.cardRadius, type: "range", min: 0, max: 28, step: 2 },
                { key: "cards.focusScale", label: "Focused Card Scale", desc: "Zoom multiplier on the centered active card (default 1.15x)", val: Theme.focusScale.toFixed(2) + "x", raw: Theme.focusScale, type: "floatRange", min: 1.06, max: 1.26, step: 0.02 },
                { key: "cards.focusGlow", label: "Focus Halo Glow Spread", desc: "Outer cyan-violet halo glow size around the centered focused card", val: Theme.focusGlow + " px", raw: Theme.focusGlow, type: "range", min: 0, max: 60, step: 4 },
                { key: "cards.unfocusedDim", label: "Unfocused Card Brightness", desc: "Opacity level of non-focused neighboring cards (lower = stronger center pop)", val: Math.round(Theme.unfocusedDim * 100) + "%", raw: Math.round(Theme.unfocusedDim * 100), type: "pctFloat", min: 30, max: 95, step: 5 },
                { key: "showHeroMeta", label: "Hero Metadata Line", desc: "Show source and playtime directly below the focused game logo", val: Theme.showHeroMeta ? "On" : "Off", raw: Theme.showHeroMeta, type: "bool" }
            ]
        }
        if (cat === 5) {
            // Libraries (full parity with js/app.js)
            var showUninst = Boolean(tk.showStorefrontUninstalled)
            var steamSilent = Boolean(tk.steamSilentAutostart)
            return [
                { key: "showStorefrontUninstalled", label: "Show uninstalled games", desc: "Include non-installed owned Steam/GOG/Epic titles in your shelves", val: showUninst ? "Show Owned" : "Hide Uninstalled", raw: showUninst, type: "bool" },
                { key: "__rescan", label: "Rescan library", desc: "Refresh Steam, GOG, Epic, Emulators, Flatpak, and custom entries now", val: "Rescan Now", type: "action", style: "soft" },
                { key: "__replay_splash", label: "Replay splash", desc: "Play the BuildSlateOS startup animation and chime immediately", val: "Replay", type: "action", style: "soft" },
                { key: "__dt_accounts", label: "Linked Accounts (Steam / GOG / Epic)", desc: "Sign in or link storefront libraries (managed in Web Shell)", val: "Info", type: "desktopTool", toolId: "web_feature" },
                { key: "__dt_storefronts", label: "Dock Storefronts & Libraries", desc: "Choose which storefront shortcut badges appear in the floating dock", val: "Info", type: "desktopTool", toolId: "web_feature" },
                { key: "__dt_hidden", label: "Hidden Games & Apps", desc: "Review and restore hidden library items", val: "Info", type: "desktopTool", toolId: "web_feature" },
                { key: "__dt_prefetch", label: "Prefetch Missing Art & Music", desc: "Download box art, hero banners, logos, and soundtrack themes", val: "Info", type: "desktopTool", toolId: "web_feature" },
                { key: "__dt_steamcmd", label: "Silent Steam Installer (SteamCMD)", desc: "Install Steam games headless without Big Picture", val: "Info", type: "desktopTool", toolId: "web_feature" },
                { key: "steamSilentAutostart", label: "Configure Steam Silent Startup", desc: "Start Steam quietly in the background when BuildSlateOS boots", val: steamSilent ? "On" : "Off", raw: steamSilent, type: "bool" },
                { key: "__dt_sgdb", label: "SteamGridDB API Key", desc: "Configure your SteamGridDB key for custom box art, heroes, and logos", val: "Info", type: "desktopTool", toolId: "web_feature" },
                { key: "__ver_info", label: "Version", desc: "Installed BuildSlateDE Native Shell build version", val: "v" + versionText, type: "info" }
            ]
        }
        if (cat === 6) {
            // Running Tasks (Focus + Force Stop!)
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
                    desc: "Source: " + String(t.source || "Active") + (t.pid ? (" · PID " + t.pid) : "") + " — Focus or Force Stop",
                    val: "Force Stop",
                    type: "taskRow",
                    taskId: String(t.id || ""),
                    taskTitle: String(t.title || ""),
                    taskPid: Number(t.pid || 0)
                })
            }
            return out
        }
        // Developer (cat === 7)
        var devOn = Boolean(tk.developerMode)
        var dockEditOn = Boolean(tk.showDockEdit)
        var editLockOn = Boolean(tk.editLock)
        return [
            { key: "developerMode", label: "Enable Developer Mode", desc: "Unlock Dock Edit button, Visual Layout Editor, and Kiosk Mode lock controls", val: devOn ? "On" : "Off", raw: devOn, type: "bool" },
            { key: "showDockEdit", label: "Edit button on dock", desc: "Show or hide the pencil layout shortcut in the bottom dock", val: dockEditOn ? "Show" : "Hide", raw: dockEditOn, type: "bool" },
            { key: "editLock", label: "Edit Lock (Kiosk Mode)", desc: "Lock layout changes and disable the Visual Edit Studio", val: editLockOn ? "Locked" : "Unlocked", raw: editLockOn, type: "bool" },
            { key: "__repo_info", label: "GitHub Update Repository", desc: "Checks Releases, Tags, and branch checksums from GitHub", val: updateRepo, type: "info" },
            { key: "__diag", label: "System Self-Check Diagnostics", desc: "Run full Qt6, Wayland, GPU, audio, and environment verification suite", val: "Open Self-Check", type: "action", style: "soft" },
            { key: "__test_overlay", label: "Test Wayland Layer-Shell Overlay", desc: "Launch buildslate-overlay-host for 10 seconds to verify top-layer rendering", val: "Launch Test", type: "action", style: "soft" },
            { key: "__backend_info", label: "Loopback Backend Connection", desc: "Live HTTP + SSE connection to launcher.py daemon", val: backendConnected ? "Connected" : "Offline", type: "info" },
            { key: "__legacy", label: "Fallback Web Shell", desc: "Switch immediately to the legacy web-based shell without losing settings", val: "Switch to Web Shell", type: "action", style: "cta" }
        ]
    }

    function ensureFocusedCardVisible() {
        if (!cardsFlick) return
        var rowH = Math.round(72 * settingsModal.uiScale)
        var gap = Math.round(10 * settingsModal.uiScale)
        var topY = settingsModal.cardIndex * (rowH + gap)
        var botY = topY + rowH
        var viewH = cardsFlick.height
        var pad = Math.round(16 * settingsModal.uiScale)
        if (topY - pad < cardsFlick.contentY) {
            cardsFlick.contentY = Math.max(0, topY - pad)
        } else if (botY + pad > cardsFlick.contentY + viewH) {
            var maxY = Math.max(0, cardsFlick.contentHeight - viewH)
            cardsFlick.contentY = Math.min(maxY, botY + pad - viewH)
        }
    }

    function adjustCard(row, delta) {
        if (!row || row.type === "info" || row.type === "fakeStepper") return
        if (row.type === "forceNative") {
            sfxConfirm()
            setForceNativeRequested(!forceNative)
            return
        }
        if (row.type === "desktopTool") {
            sfxConfirm()
            desktopToolRequested(String(row.toolId || ""))
            return
        }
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
            var sIdx = row.opts.indexOf(row.raw !== undefined ? row.raw : row.val)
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
        if (row.type === "taskRow") {
            sfxConfirm()
            terminateTaskRequested(row.taskId, row.taskTitle, row.taskPid)
            return
        }
        if (row.type === "action") {
            sfxConfirm()
            if (row.key === "__hud_toggle") toggleFpsHudRequested()
            else if (row.key === "__hud_pos") cycleHudPosRequested()
            else if (row.key === "__update") checkOrInstallUpdateRequested()
            else if (row.key === "__rollback") rollbackRequested()
            else if (row.key === "__rescan") rescanLibraryRequested()
            else if (row.key === "__replay_splash") replaySplashRequested()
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
        cardsFlick.contentY = 0
        catFadeAnim.restart()
        sfxMove()
    }

    function moveVertical(delta) {
        if (sidebarFocused) {
            activeCategory = (activeCategory + delta + categories.length) % categories.length
            cardIndex = 0
            cardsFlick.contentY = 0
            catFadeAnim.restart()
            sfxMove()
        } else {
            var rows = cardsForCategory(activeCategory)
            if (rows.length > 0) {
                cardIndex = (cardIndex + delta + rows.length) % rows.length
                ensureFocusedCardVisible()
                sfxMove()
            }
        }
    }

    function moveHorizontal(delta) {
        if (sidebarFocused) {
            if (delta > 0) {
                sidebarFocused = false
                cardIndex = 0
                ensureFocusedCardVisible()
                sfxMove()
            }
        } else {
            var rows = cardsForCategory(activeCategory)
            var row = (cardIndex >= 0 && cardIndex < rows.length) ? rows[cardIndex] : null
            var isStepperRow = row && (row.type === "enum" || row.type === "range" || row.type === "floatRange" || row.type === "pctFloat" || row.type === "sysvol" || row.type === "sfxPreset" || row.type === "splashPreset")
            if (delta < 0 && !isStepperRow) {
                sidebarFocused = true
                sfxMove()
                return
            }
            if (isStepperRow) {
                adjustCard(row, delta)
            }
        }
    }

    function triggerFocused() {
        if (sidebarFocused) {
            sidebarFocused = false
            cardIndex = 0
            ensureFocusedCardVisible()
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

    onOpenChanged: {
        if (open && cardsFlick) {
            cardsFlick.contentY = 0
            catFadeAnim.restart()
        }
    }

    anchors.fill: parent
    visible: open || opacity > 0.01
    opacity: open ? 1.0 : 0.0
    z: 94
    Behavior on opacity { NumberAnimation { duration: 200; easing.type: Easing.OutCubic } }

    // Backdrop dim
    Rectangle {
        anchors.fill: parent
        color: Qt.rgba(4/255, 6/255, 12/255, 0.72)
        MouseArea {
            anchors.fill: parent
            enabled: settingsModal.open
            onClicked: settingsModal.closeRequested()
        }
    }

    // .s2-shell (90% x 88%, radius 20, two-tone: 276px darker sidebar + lighter main pane)
    Rectangle {
        id: s2Shell
        anchors.centerIn: parent
        width: Math.min(Math.round(parent.width * 0.90), Math.round(1480 * settingsModal.uiScale))
        height: Math.min(Math.round(parent.height * 0.88), Math.round(920 * settingsModal.uiScale))
        radius: Math.round(20 * settingsModal.uiScale)
        color: Theme.s2MainBg
        border.width: 1
        border.color: Theme.isLight ? Theme.glassBorder : Qt.rgba(1, 1, 1, 0.12)
        clip: true
        scale: settingsModal.open ? 1.0 : 0.96
        Behavior on scale { NumberAnimation { duration: 210; easing.type: Easing.OutCubic } }

        MouseArea { anchors.fill: parent }

        RowLayout {
            anchors.fill: parent
            spacing: 0

            // ==================== LEFT SIDEBAR (.s2-sidebar) ====================
            Rectangle {
                Layout.preferredWidth: Math.round(276 * settingsModal.uiScale)
                Layout.fillHeight: true
                color: Theme.s2SidebarBg

                Rectangle {
                    anchors.right: parent.right
                    anchors.top: parent.top
                    anchors.bottom: parent.bottom
                    width: 1
                    color: Theme.glassBorder
                }

                ColumnLayout {
                    anchors.fill: parent
                    anchors.leftMargin: Math.round(14 * settingsModal.uiScale)
                    anchors.rightMargin: Math.round(14 * settingsModal.uiScale)
                    anchors.topMargin: Math.round(16 * settingsModal.uiScale)
                    anchors.bottomMargin: Math.round(14 * settingsModal.uiScale)
                    spacing: Math.round(10 * settingsModal.uiScale)

                    // .s2-brand ("Settings" + "v0.9.21")
                    RowLayout {
                        Layout.fillWidth: true
                        Layout.leftMargin: Math.round(10 * settingsModal.uiScale)
                        Layout.rightMargin: Math.round(10 * settingsModal.uiScale)
                        Layout.bottomMargin: Math.round(4 * settingsModal.uiScale)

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
                        spacing: Math.round(3 * settingsModal.uiScale)

                        Repeater {
                            model: settingsModal.categories
                            delegate: Item {
                                id: navRow
                                required property var modelData
                                required property int index
                                readonly property bool isAct: settingsModal.activeCategory === index
                                // Exact CSS: .s2-nav-btn.focus (solid gradient + dark text) ONLY when sidebar has keyboard focus;
                                // .s2-nav-btn.active (translucent purple glass + crisp border + WHITE text) otherwise!
                                readonly property bool isKeyFoc: isAct && settingsModal.sidebarFocused

                                Layout.fillWidth: true
                                Layout.preferredHeight: Math.round(40 * settingsModal.uiScale)

                                // Soft purple glow halo behind keyboard-focused sidebar pill
                                Rectangle {
                                    visible: navRow.isKeyFoc
                                    anchors.fill: parent
                                    anchors.margins: -Math.round(3 * settingsModal.uiScale)
                                    radius: Math.round(14 * settingsModal.uiScale)
                                    color: Theme.withAlpha(Theme.accent2, 0.24)
                                }

                                Rectangle {
                                    anchors.fill: parent
                                    radius: Math.round(11 * settingsModal.uiScale)
                                    color: navRow.isKeyFoc
                                           ? Theme.accent
                                           : (navRow.isAct ? Theme.withAlpha(Theme.accent2, 0.24) : (navMa.containsMouse ? Theme.glass : "transparent"))
                                    border.width: (navRow.isAct && !navRow.isKeyFoc) ? 1 : 0
                                    border.color: Theme.mixColor(Theme.accent2, Theme.accent, 0.62, 1.0)
                                    gradient: navRow.isKeyFoc ? navFocusGrad : (navRow.isAct ? navActiveGlassGrad : null)
                                    Behavior on color { ColorAnimation { duration: 130; easing.type: Easing.OutCubic } }

                                    Gradient {
                                        id: navFocusGrad
                                        orientation: Gradient.Horizontal
                                        GradientStop { position: 0.0; color: "#8be7ff" }
                                        GradientStop { position: 0.52; color: "#98a9fc" }
                                        GradientStop { position: 1.0; color: Theme.accent2 }
                                    }
                                    Gradient {
                                        id: navActiveGlassGrad
                                        orientation: Gradient.Horizontal
                                        GradientStop { position: 0.0; color: Theme.withAlpha(Theme.accent, 0.22) }
                                        GradientStop { position: 1.0; color: Theme.withAlpha(Theme.accent2, 0.28) }
                                    }

                                    Text {
                                        anchors.verticalCenter: parent.verticalCenter
                                        anchors.left: parent.left
                                        anchors.leftMargin: Math.round(13 * settingsModal.uiScale)
                                        text: navRow.modelData.label
                                        color: navRow.isKeyFoc ? "#090c12" : (navRow.isAct || navMa.containsMouse ? Theme.fg : Theme.fg2)
                                        font.family: Theme.fontFamily
                                        font.pixelSize: Math.round(14 * settingsModal.uiScale)
                                        font.weight: navRow.isKeyFoc ? Font.Bold : Font.DemiBold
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
                                            cardsFlick.contentY = 0
                                            catFadeAnim.restart()
                                            settingsModal.sfxMove()
                                        }
                                    }
                                }
                            }
                        }
                    }

                    Item { Layout.fillHeight: true }

                    // .s2-sidebar-foot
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
                        Behavior on border.color { ColorAnimation { duration: 120 } }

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
                        Behavior on border.color { ColorAnimation { duration: 120 } }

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
                Layout.leftMargin: Math.round(28 * settingsModal.uiScale)
                Layout.rightMargin: Math.round(28 * settingsModal.uiScale)
                Layout.topMargin: Math.round(24 * settingsModal.uiScale)
                Layout.bottomMargin: Math.round(20 * settingsModal.uiScale)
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
                        Layout.topMargin: Math.round(4 * settingsModal.uiScale)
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

                // .s2-cards scrollable list with smooth auto-scroll & category cross-fade
                Flickable {
                    id: cardsFlick
                    Layout.fillWidth: true
                    Layout.fillHeight: true
                    contentWidth: width
                    contentHeight: cardsCol.implicitHeight + Math.round(26 * settingsModal.uiScale)
                    clip: true
                    boundsBehavior: Flickable.StopAtBounds

                    Behavior on contentY { NumberAnimation { duration: 170; easing.type: Easing.OutCubic } }

                    ColumnLayout {
                        id: cardsCol
                        width: parent.width - Math.round(10 * settingsModal.uiScale)
                        spacing: Math.round(10 * settingsModal.uiScale)
                        opacity: 1.0

                        NumberAnimation {
                            id: catFadeAnim
                            target: cardsCol
                            property: "opacity"
                            from: 0.35
                            to: 1.0
                            duration: 180
                            easing.type: Easing.OutCubic
                        }

                        Repeater {
                            model: settingsModal.cardsForCategory(settingsModal.activeCategory)
                            delegate: Item {
                                id: cardWrap
                                required property var modelData
                                required property int index
                                readonly property bool isCardFoc: !settingsModal.sidebarFocused && settingsModal.cardIndex === index
                                readonly property string rowType: String(modelData.type || "action")
                                readonly property string btnStyle: String(modelData.style || "soft")
                                readonly property bool isStepper: rowType === "enum" || rowType === "range" || rowType === "floatRange" || rowType === "pctFloat" || rowType === "sysvol" || rowType === "sfxPreset" || rowType === "splashPreset" || rowType === "fakeStepper"

                                Layout.fillWidth: true
                                Layout.preferredHeight: Math.round(72 * settingsModal.uiScale)

                                // Soft outer purple halo glow behind focused card (exact screenshot look!)
                                Rectangle {
                                    visible: cardWrap.isCardFoc
                                    anchors.fill: parent
                                    anchors.margins: -Math.round(3 * settingsModal.uiScale)
                                    radius: Math.round(17 * settingsModal.uiScale)
                                    color: Theme.withAlpha(Theme.accent2, 0.16)
                                }

                                Rectangle {
                                    id: s2Card
                                    anchors.fill: parent
                                    radius: Math.round(14 * settingsModal.uiScale)
                                    color: cardWrap.isCardFoc
                                           ? Theme.mixColor(Theme.accent2, Theme.s2CardBg, 0.22, 1.0)
                                           : Theme.s2CardBg
                                    border.width: cardWrap.isCardFoc ? 2 : 1
                                    border.color: cardWrap.isCardFoc
                                                  ? Theme.mixColor(Theme.accent2, Theme.accent, 0.64, 1.0)
                                                  : (cardMa.containsMouse ? Theme.withAlpha(Theme.accent, 0.45) : Theme.s2CardBorder)
                                    gradient: cardWrap.isCardFoc ? cardFocusGrad : null
                                    Behavior on border.color { ColorAnimation { duration: 140; easing.type: Easing.OutCubic } }

                                    Gradient {
                                        id: cardFocusGrad
                                        orientation: Gradient.Horizontal
                                        GradientStop { position: 0.0; color: Theme.mixColor(Theme.accent, Theme.s2MainBg, 0.16, 1.0) }
                                        GradientStop { position: 1.0; color: Theme.mixColor(Theme.accent2, Theme.s2MainBg, 0.22, 1.0) }
                                    }

                                    RowLayout {
                                        anchors.fill: parent
                                        anchors.leftMargin: Math.round(20 * settingsModal.uiScale)
                                        anchors.rightMargin: Math.round(20 * settingsModal.uiScale)
                                        spacing: Math.round(18 * settingsModal.uiScale)

                                        ColumnLayout {
                                            Layout.fillWidth: true
                                            spacing: Math.round(3 * settingsModal.uiScale)

                                            Text {
                                                text: String(cardWrap.modelData.label || "")
                                                color: Theme.fg
                                                font.family: Theme.fontFamily
                                                font.pixelSize: Math.round(15.5 * settingsModal.uiScale)
                                                font.weight: Font.DemiBold
                                                elide: Text.ElideRight
                                                Layout.fillWidth: true
                                            }
                                            Text {
                                                Layout.fillWidth: true
                                                text: String(cardWrap.modelData.desc || "")
                                                color: Theme.fg2
                                                font.family: Theme.fontFamily
                                                font.pixelSize: Math.round(12.5 * settingsModal.uiScale)
                                                elide: Text.ElideRight
                                            }
                                        }

                                        // Plain info readout (matches screenshot right-aligned muted labels)
                                        Text {
                                            visible: cardWrap.rowType === "info"
                                            text: String(cardWrap.modelData.val || "")
                                            color: Theme.fg2
                                            font.family: Theme.fontFamily
                                            font.pixelSize: Math.round(13 * settingsModal.uiScale)
                                            font.weight: Font.Medium
                                        }

                                        // Stepper pill (< Value >) matching screenshot "Choose Settings Backup"
                                        Rectangle {
                                            visible: cardWrap.isStepper
                                            Layout.preferredWidth: Math.max(Math.round(154 * settingsModal.uiScale), Math.round(stepLbl.implicitWidth + 54 * settingsModal.uiScale))
                                            Layout.preferredHeight: Math.round(36 * settingsModal.uiScale)
                                            radius: Math.round(10 * settingsModal.uiScale)
                                            color: Qt.rgba(1, 1, 1, Theme.isLight ? 0.65 : 0.055)
                                            border.width: 1
                                            border.color: cardWrap.isCardFoc ? Theme.mixColor(Theme.accent2, Theme.accent, 0.55, 1.0) : Theme.glassBorder
                                            opacity: cardWrap.rowType === "fakeStepper" && settingsModal.backupCount === 0 ? 0.72 : 1.0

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
                                                        enabled: cardWrap.rowType !== "fakeStepper"
                                                        cursorShape: Qt.PointingHandCursor
                                                        onClicked: settingsModal.adjustCard(cardWrap.modelData, -1)
                                                    }
                                                }
                                                Text {
                                                    id: stepLbl
                                                    Layout.fillWidth: true
                                                    horizontalAlignment: Text.AlignHCenter
                                                    text: String(cardWrap.modelData.val || "")
                                                    color: cardWrap.rowType === "fakeStepper" && settingsModal.backupCount === 0 ? Theme.fg2 : Theme.fg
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
                                                        enabled: cardWrap.rowType !== "fakeStepper"
                                                        cursorShape: Qt.PointingHandCursor
                                                        onClicked: settingsModal.adjustCard(cardWrap.modelData, 1)
                                                    }
                                                }
                                            }
                                        }

                                        // Running task dual buttons: Focus + Force Stop
                                        Row {
                                            visible: cardWrap.rowType === "taskRow"
                                            spacing: Math.round(8 * settingsModal.uiScale)

                                            Rectangle {
                                                width: Math.round(86 * settingsModal.uiScale)
                                                height: Math.round(34 * settingsModal.uiScale)
                                                radius: Math.round(10 * settingsModal.uiScale)
                                                color: Theme.withAlpha(Theme.accent, 0.18)
                                                border.width: 1
                                                border.color: Theme.withAlpha(Theme.accent2, 0.40)
                                                Text {
                                                    anchors.centerIn: parent
                                                    text: "Focus"
                                                    color: Theme.mixColor(Theme.accent2, Theme.accent, 0.35, 1.0)
                                                    font.family: Theme.fontFamily
                                                    font.pixelSize: Math.round(12.5 * settingsModal.uiScale)
                                                    font.weight: Font.Bold
                                                }
                                                MouseArea {
                                                    anchors.fill: parent
                                                    cursorShape: Qt.PointingHandCursor
                                                    onClicked: settingsModal.focusTaskRequested(
                                                        String(cardWrap.modelData.taskId || ""),
                                                        String(cardWrap.modelData.taskTitle || ""),
                                                        Number(cardWrap.modelData.taskPid || 0)
                                                    )
                                                }
                                            }

                                            Rectangle {
                                                width: Math.round(112 * settingsModal.uiScale)
                                                height: Math.round(34 * settingsModal.uiScale)
                                                radius: Math.round(10 * settingsModal.uiScale)
                                                color: Qt.rgba(239/255, 68/255, 68/255, 0.20)
                                                border.width: 1
                                                border.color: Qt.rgba(248/255, 113/255, 113/255, 0.55)
                                                Text {
                                                    anchors.centerIn: parent
                                                    text: "Force Stop ›"
                                                    color: "#fecaca"
                                                    font.family: Theme.fontFamily
                                                    font.pixelSize: Math.round(12.5 * settingsModal.uiScale)
                                                    font.weight: Font.Bold
                                                }
                                                MouseArea {
                                                    anchors.fill: parent
                                                    cursorShape: Qt.PointingHandCursor
                                                    onClicked: settingsModal.terminateTaskRequested(
                                                        String(cardWrap.modelData.taskId || ""),
                                                        String(cardWrap.modelData.taskTitle || ""),
                                                        Number(cardWrap.modelData.taskPid || 0)
                                                    )
                                                }
                                            }
                                        }

                                        // Action / Bool / ForceNative Button Pill (.srow-act vs .srow-act.update-ready)
                                        Rectangle {
                                            visible: cardWrap.rowType !== "info" && cardWrap.rowType !== "taskRow" && !cardWrap.isStepper
                                            readonly property bool isBoolOn: (cardWrap.rowType === "bool" || cardWrap.rowType === "forceNative") && Boolean(cardWrap.modelData.raw)
                                            // Exact screenshot look: bright cyan->violet CTA pill when focused card is CTA, or update-ready, or active toggle
                                            readonly property bool isGradBtn: cardWrap.btnStyle === "gradient" || (cardWrap.btnStyle === "cta" && cardWrap.isCardFoc) || (cardWrap.rowType === "forceNative" && Boolean(cardWrap.modelData.raw))
                                            Layout.preferredWidth: Math.max(Math.round(112 * settingsModal.uiScale), Math.round(actRow.implicitWidth + 28 * settingsModal.uiScale))
                                            Layout.preferredHeight: Math.round(35 * settingsModal.uiScale)
                                            radius: Math.round(10 * settingsModal.uiScale)
                                            color: isGradBtn
                                                   ? Theme.accent
                                                   : (isBoolOn ? Theme.withAlpha(Theme.accent, 0.22) : Theme.withAlpha(Theme.accent2, 0.20))
                                            border.width: isGradBtn ? 0 : 1
                                            border.color: isBoolOn
                                                          ? Theme.withAlpha(Theme.accent, 0.72)
                                                          : Theme.withAlpha(Theme.accent2, 0.38)
                                            gradient: isGradBtn ? ctaGrad : softActGrad

                                            Gradient {
                                                id: ctaGrad
                                                orientation: Gradient.Horizontal
                                                GradientStop { position: 0.0; color: "#8be7ff" }
                                                GradientStop { position: 0.52; color: "#98a9fc" }
                                                GradientStop { position: 1.0; color: Theme.accent2 }
                                            }
                                            Gradient {
                                                id: softActGrad
                                                orientation: Gradient.Horizontal
                                                GradientStop { position: 0.0; color: Theme.withAlpha(Theme.accent, 0.18) }
                                                GradientStop { position: 1.0; color: Theme.withAlpha(Theme.accent2, 0.24) }
                                            }

                                            Row {
                                                id: actRow
                                                anchors.centerIn: parent
                                                spacing: Math.round(6 * settingsModal.uiScale)

                                                Text {
                                                    anchors.verticalCenter: parent.verticalCenter
                                                    text: String(cardWrap.modelData.val || "")
                                                    color: parent.parent.isGradBtn
                                                           ? "#080b12"
                                                           : (parent.parent.isBoolOn ? Theme.accent : Theme.mixColor(Theme.accent2, Theme.accent, 0.35, 1.0))
                                                    font.family: Theme.fontFamily
                                                    font.pixelSize: Math.round(13 * settingsModal.uiScale)
                                                    font.weight: parent.parent.isGradBtn ? Font.ExtraBold : Font.Bold
                                                }
                                                Text {
                                                    visible: cardWrap.rowType !== "bool"
                                                    anchors.verticalCenter: parent.verticalCenter
                                                    text: "›"
                                                    color: parent.parent.isGradBtn ? "#080b12" : Theme.mixColor(Theme.accent2, Theme.accent, 0.35, 1.0)
                                                    font.pixelSize: Math.round(15 * settingsModal.uiScale)
                                                    font.weight: Font.Bold
                                                }
                                            }
                                        }
                                    }

                                    MouseArea {
                                        id: cardMa
                                        anchors.fill: parent
                                        z: -1
                                        hoverEnabled: true
                                        cursorShape: (cardWrap.rowType === "info" || cardWrap.rowType === "fakeStepper") ? Qt.ArrowCursor : Qt.PointingHandCursor
                                        onEntered: {
                                            settingsModal.sidebarFocused = false
                                            settingsModal.cardIndex = cardWrap.index
                                        }
                                        onClicked: {
                                            settingsModal.sidebarFocused = false
                                            settingsModal.cardIndex = cardWrap.index
                                            settingsModal.adjustCard(cardWrap.modelData, 1)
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
}
