import QtQuick
import QtQuick.Layouts
import tokens 1.0

// Exact 1:1 port of .s2-shell SteamOS-Style Settings 2 (styles.css lines 3542-3749)
Item {
    id: settingsModal
    property bool open: false
    property int activeCategory: 0
    property bool sidebarFocused: true
    property int cardIndex: 0
    property string versionText: "0.9.8"
    property string updateButtonLabel: "Check for Updates"
    property bool fpsHudEnabled: false
    property real uiScale: 1.0

    signal closeRequested()
    signal openDiagnosticsRequested()
    signal switchToLegacyRequested()
    signal checkOrInstallUpdateRequested()
    signal rescanLibraryRequested()
    signal toggleFpsHudRequested()
    signal cycleHudPosRequested()
    signal updateSettingRequested(string key, var value)

    readonly property var categories: [
        { id: "appearance", label: "Appearance", sub: "Theme, accent palette, and backdrop dimming" },
        { id: "layout", label: "Layout & Cards", sub: "Card dimensions, spacing, corners, and focus styling" },
        { id: "overlay", label: "Overlay & HUD", sub: "Performance overlay, clock, and widget visibility" },
        { id: "system", label: "System & Updates", sub: "Library refresh, diagnostics, updates, and shell mode" }
    ]

    readonly property var themeOptions: ["dark", "midnight", "black", "light"]
    readonly property var accentPresets: ["#6ee7ff", "#38bdf8", "#a855f7", "#22c55e", "#f59e0b", "#f43f5e"]
    readonly property var highlightPresets: ["#a855f7", "#6366f1", "#ec4899", "#06b6d4", "#10b981", "#f97316"]

    function cardsForCategory(cat) {
        if (cat === 0) {
            return [
                { key: "theme", label: "Color Theme", desc: "Switch between Dark, Midnight, Pure Black, and Light palettes", val: Theme.themeName, type: "enum", opts: themeOptions },
                { key: "accentColor", label: "Accent Color", desc: "Primary highlight used on focus rings, icons, and gradients", val: String(Theme.accent), type: "enum", opts: accentPresets },
                { key: "highlightColor", label: "Highlight Color", desc: "Secondary gradient color for pills, guide drawer, and buttons", val: String(Theme.accent2), type: "enum", opts: highlightPresets },
                { key: "background.dimmer", label: "Backdrop Dimmer", desc: "Darkness of the vignette scrim behind the game carousel", val: Math.round(Theme.bgDim * 100) + "%", raw: Math.round(Theme.bgDim * 100), type: "range", min: 10, max: 85, step: 5 }
            ]
        }
        if (cat === 1) {
            return [
                { key: "layout.cardBaseHeight", label: "Card Base Height", desc: "Vertical size of game tiles at 1080p (default 344 px)", val: Theme.cardHeight + " px", raw: Theme.cardHeight, type: "range", min: 260, max: 440, step: 12 },
                { key: "layout.cardGap", label: "Card Spacing", desc: "Horizontal gap between tiles in the shelf (default 28 px)", val: Theme.cardGap + " px", raw: Theme.cardGap, type: "range", min: 14, max: 52, step: 4 },
                { key: "layout.cardRadius", label: "Card Corner Radius", desc: "Rounded corner radius on box art (default 16 px)", val: Theme.cardRadius + " px", raw: Theme.cardRadius, type: "range", min: 0, max: 28, step: 2 },
                { key: "cards.focusScale", label: "Focused Card Scale", desc: "Zoom multiplier on the active card (default 1.15x)", val: Theme.focusScale.toFixed(2) + "x", raw: Theme.focusScale, type: "floatRange", min: 1.05, max: 1.25, step: 0.02 },
                { key: "playtimeOnCards", label: "Playtime Under Cards", desc: "Show compact playtime readout below each game cover", val: Theme.playtimeOnCards ? "On" : "Off", raw: Theme.playtimeOnCards, type: "bool" }
            ]
        }
        if (cat === 2) {
            return [
                { key: "__hud_toggle", label: "Performance HUD", desc: "Show live FPS, CPU, GPU, and temperature pill", val: fpsHudEnabled ? "On" : "Off", type: "action" },
                { key: "__hud_pos", label: "HUD Screen Corner", desc: "Cycle placement around top or bottom screen edges", val: Theme.perfHudPosition, type: "action" },
                { key: "widgets.showClock", label: "Top Bar Clock", desc: "Display current time in the top-right corner", val: Theme.showClock ? "On" : "Off", raw: Theme.showClock, type: "bool" },
                { key: "widgets.showDate", label: "Top Bar Date", desc: "Display weekday and date next to the clock", val: Theme.showDate ? "On" : "Off", raw: Theme.showDate, type: "bool" },
                { key: "widgets.showStatusIcons", label: "Status Badges", desc: "Show Controller, Wi-Fi, and Bluetooth status tiles", val: Theme.showStatusIcons ? "On" : "Off", raw: Theme.showStatusIcons, type: "bool" }
            ]
        }
        return [
            { key: "__update", label: "BuildSlateDE Updates", desc: "Current version v" + versionText + " — check GitHub Releases", val: updateButtonLabel, type: "action" },
            { key: "__rescan", label: "Rescan Game Library", desc: "Refresh Steam, GOG, Epic, Flatpak, and custom entries", val: "Rescan Now", type: "action" },
            { key: "__diag", label: "System Diagnostics", desc: "Inspect Qt6, Wayland, GPU, and overlay self-check", val: "Open View", type: "action" },
            { key: "__legacy", label: "Switch to Web Based UI", desc: "Temporarily switch back to the legacy web shell", val: "Switch", type: "action" }
        ]
    }

    function adjustCard(row, delta) {
        if (!row) return
        if (row.type === "bool") {
            updateSettingRequested(row.key, !row.raw)
            return
        }
        if (row.type === "enum") {
            var idx = row.opts.indexOf(row.val)
            if (idx < 0) idx = 0
            var nxt = row.opts[(idx + delta + row.opts.length) % row.opts.length]
            updateSettingRequested(row.key, nxt)
            return
        }
        if (row.type === "range") {
            var nv = Math.max(row.min, Math.min(row.max, row.raw + delta * row.step))
            updateSettingRequested(row.key, nv)
            return
        }
        if (row.type === "floatRange") {
            var fv = Math.max(row.min, Math.min(row.max, Math.round((row.raw + delta * row.step) * 100) / 100))
            updateSettingRequested(row.key, fv)
            return
        }
        if (row.type === "action") {
            if (row.key === "__hud_toggle") toggleFpsHudRequested()
            else if (row.key === "__hud_pos") cycleHudPosRequested()
            else if (row.key === "__update") checkOrInstallUpdateRequested()
            else if (row.key === "__rescan") rescanLibraryRequested()
            else if (row.key === "__diag") openDiagnosticsRequested()
            else if (row.key === "__legacy") switchToLegacyRequested()
        }
    }

    function moveVertical(delta) {
        if (sidebarFocused) {
            activeCategory = (activeCategory + delta + categories.length) % categories.length
            cardIndex = 0
        } else {
            var rows = cardsForCategory(activeCategory)
            if (rows.length > 0) cardIndex = (cardIndex + delta + rows.length) % rows.length
        }
    }

    function moveHorizontal(delta) {
        if (sidebarFocused) {
            if (delta > 0) {
                sidebarFocused = false
                cardIndex = 0
            }
        } else {
            var rows = cardsForCategory(activeCategory)
            var row = (cardIndex >= 0 && cardIndex < rows.length) ? rows[cardIndex] : null
            if (delta < 0 && (!row || row.type === "action")) {
                sidebarFocused = true
                return
            }
            if (row && row.type !== "action") {
                adjustCard(row, delta)
            }
        }
    }

    function triggerFocused() {
        if (sidebarFocused) {
            sidebarFocused = false
            cardIndex = 0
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
        } else {
            closeRequested()
        }
    }

    anchors.fill: parent
    visible: open
    z: 94

    Rectangle {
        anchors.fill: parent
        color: Qt.rgba(0, 0, 0, 0.62)
        MouseArea {
            anchors.fill: parent
            onClicked: settingsModal.closeRequested()
        }
    }

    // .s2-shell (90% x 88%, radius 20, 276px sidebar + 1fr main)
    Rectangle {
        anchors.centerIn: parent
        width: Math.min(Math.round(parent.width * 0.90), Math.round(1440 * settingsModal.uiScale))
        height: Math.min(Math.round(parent.height * 0.88), Math.round(920 * settingsModal.uiScale))
        radius: Math.round(20 * settingsModal.uiScale)
        color: Theme.panelSolid
        border.width: 1
        border.color: Theme.glassBorder
        clip: true

        MouseArea { anchors.fill: parent }

        RowLayout {
            anchors.fill: parent
            spacing: 0

            // .s2-sidebar (276px)
            Rectangle {
                Layout.preferredWidth: Math.round(276 * settingsModal.uiScale)
                Layout.fillHeight: true
                color: Theme.withAlpha(Theme.panelSolid, 0.92)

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
                    spacing: Math.round(10 * settingsModal.uiScale)

                    // .s2-brand
                    RowLayout {
                        Layout.fillWidth: true
                        Layout.leftMargin: Math.round(8 * settingsModal.uiScale)
                        Layout.rightMargin: Math.round(8 * settingsModal.uiScale)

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

                    // .s2-nav
                    ColumnLayout {
                        Layout.fillWidth: true
                        spacing: Math.round(4 * settingsModal.uiScale)

                        Repeater {
                            model: settingsModal.categories
                            delegate: Rectangle {
                                required property var modelData
                                required property int index
                                readonly property bool isAct: settingsModal.activeCategory === index
                                readonly property bool isFoc: settingsModal.sidebarFocused && isAct

                                Layout.fillWidth: true
                                Layout.preferredHeight: Math.round(40 * settingsModal.uiScale)
                                radius: Math.round(11 * settingsModal.uiScale)
                                color: isFoc ? Theme.accent : (isAct ? Theme.withAlpha(Theme.accent, 0.16) : "transparent")
                                border.width: isFoc ? 0 : (isAct ? 1 : 0)
                                border.color: Theme.mixColor(Theme.accent, Theme.accent2, 0.40, 0.7)
                                gradient: isFoc ? navFocGrad : null

                                Gradient {
                                    id: navFocGrad
                                    orientation: Gradient.Horizontal
                                    GradientStop { position: 0.0; color: Theme.accent }
                                    GradientStop { position: 1.0; color: Theme.mixColor(Theme.accent2, Theme.accent, 0.34, 1.0) }
                                }

                                Text {
                                    anchors.verticalCenter: parent.verticalCenter
                                    anchors.left: parent.left
                                    anchors.leftMargin: Math.round(13 * settingsModal.uiScale)
                                    text: modelData.label
                                    color: isFoc ? Theme.accentText : (isAct ? Theme.fg : Theme.fg2)
                                    font.family: Theme.fontFamily
                                    font.pixelSize: Math.round(14 * settingsModal.uiScale)
                                    font.weight: isFoc ? Font.Bold : Font.DemiBold
                                }

                                MouseArea {
                                    anchors.fill: parent
                                    cursorShape: Qt.PointingHandCursor
                                    onClicked: {
                                        settingsModal.activeCategory = index
                                        settingsModal.sidebarFocused = false
                                        settingsModal.cardIndex = 0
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
                        Layout.preferredHeight: Math.round(38 * settingsModal.uiScale)
                        radius: Math.round(10 * settingsModal.uiScale)
                        color: Theme.glass
                        border.width: 1
                        border.color: Theme.glassBorder

                        Text {
                            anchors.centerIn: parent
                            text: "Close Settings (B)"
                            color: Theme.fg
                            font.family: Theme.fontFamily
                            font.pixelSize: Math.round(13 * settingsModal.uiScale)
                            font.weight: Font.DemiBold
                        }

                        MouseArea {
                            anchors.fill: parent
                            cursorShape: Qt.PointingHandCursor
                            onClicked: settingsModal.closeRequested()
                        }
                    }
                }
            }

            // .s2-main
            ColumnLayout {
                Layout.fillWidth: true
                Layout.fillHeight: true
                Layout.margins: Math.round(26 * settingsModal.uiScale)
                spacing: Math.round(14 * settingsModal.uiScale)

                // .s2-main-head
                RowLayout {
                    Layout.fillWidth: true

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
                            text: settingsModal.categories[settingsModal.activeCategory].sub
                            color: Theme.fg2
                            font.family: Theme.fontFamily
                            font.pixelSize: Math.round(13 * settingsModal.uiScale)
                        }
                    }

                    Text {
                        text: "◄ ► Adjust   •   A Select   •   B Back"
                        color: Theme.fg2
                        font.family: Theme.fontFamily
                        font.pixelSize: Math.round(12 * settingsModal.uiScale)
                    }
                }

                Rectangle {
                    Layout.fillWidth: true
                    Layout.preferredHeight: 1
                    color: Theme.glassBorder
                }

                // .s2-cards
                Flickable {
                    Layout.fillWidth: true
                    Layout.fillHeight: true
                    contentWidth: width
                    contentHeight: cardsCol.implicitHeight + Math.round(20 * settingsModal.uiScale)
                    clip: true

                    ColumnLayout {
                        id: cardsCol
                        width: parent.width
                        spacing: Math.round(10 * settingsModal.uiScale)

                        Repeater {
                            model: settingsModal.cardsForCategory(settingsModal.activeCategory)
                            delegate: Rectangle {
                                id: s2Card
                                required property var modelData
                                required property int index
                                readonly property bool isCardFoc: !settingsModal.sidebarFocused && settingsModal.cardIndex === index

                                Layout.fillWidth: true
                                Layout.preferredHeight: Math.round(74 * settingsModal.uiScale)
                                radius: Math.round(14 * settingsModal.uiScale)
                                color: isCardFoc ? Theme.withAlpha(Theme.accent, 0.11) : Theme.glass
                                border.width: isCardFoc ? 2 : 1
                                border.color: isCardFoc ? Theme.accent : Theme.glassBorder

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
                                            font.pixelSize: Math.round(16 * settingsModal.uiScale)
                                            font.weight: Font.DemiBold
                                        }
                                        Text {
                                            Layout.fillWidth: true
                                            text: String(s2Card.modelData.desc || "")
                                            color: Theme.fg2
                                            font.family: Theme.fontFamily
                                            font.pixelSize: Math.round(12 * settingsModal.uiScale)
                                            elide: Text.ElideRight
                                        }
                                    }

                                    // Value chip / stepper
                                    Rectangle {
                                        Layout.preferredWidth: Math.max(Math.round(120 * settingsModal.uiScale), Math.round(valText.implicitWidth + 32 * settingsModal.uiScale))
                                        Layout.preferredHeight: Math.round(36 * settingsModal.uiScale)
                                        radius: Math.round(10 * settingsModal.uiScale)
                                        color: s2Card.isCardFoc ? Theme.accent : Qt.rgba(0, 0, 0, Theme.isLight ? 0.08 : 0.28)
                                        border.width: s2Card.isCardFoc ? 0 : 1
                                        border.color: Theme.glassBorder

                                        Text {
                                            id: valText
                                            anchors.centerIn: parent
                                            text: String(s2Card.modelData.val || "")
                                            color: s2Card.isCardFoc ? Theme.accentText : Theme.accent
                                            font.family: Theme.fontFamily
                                            font.pixelSize: Math.round(13 * settingsModal.uiScale)
                                            font.weight: Font.Bold
                                        }
                                    }
                                }

                                MouseArea {
                                    anchors.fill: parent
                                    hoverEnabled: true
                                    cursorShape: Qt.PointingHandCursor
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
