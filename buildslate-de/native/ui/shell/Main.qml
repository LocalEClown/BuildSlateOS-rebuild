import QtQuick
import QtQuick.Layouts
import QtQuick.Window
import "../tokens"

// BuildSlateOS Native v0.9.5 Home Shell + Quick Guide Bar.
// Visually matched 1:1 to the reference screenshots (v0.5.8__1__ / v0.5.8__2__):
// - Auto-revealing clean pill TopBar with clock, date, gamepad, audio, gear & power
// - Optional top-center live telemetry pill (only when enabled in user config)
// - Clean pure game logo at top-left (no clutter underneath)
// - Vertically & horizontally centered 2:3 poster carousel with cyan glow on focused card
// - Centered floating circular glass DockBar with cyan-purple utility circles
// - Soft dim veil when TopBar is focused
// - Slide-in Native Quick Guide Bar with Switch Back to Old Version (v0.7.41)
Window {
    id: win
    visible: true
    width: 1280
    height: 720
    visibility: Window.FullScreen
    title: "BuildSlateOS — v" + bridge.version
    color: Theme.base

    // Explicit deterministic focus zones: "topbar" | "grid" | "dock" | "guide" | "selfcheck"
    property string focusZone: "grid"
    property int topbarFocusIndex: 0
    property int gridIndex: 0
    property int dockIndex: 0
    property bool guideOpen: false
    property bool diagnosticsOpen: false

    // Responsive 2:3 poster sizing so 5-6 cards fit cleanly across 720p/1080p/projector
    readonly property int cardH: Math.round(Math.max(226, Math.min(340, win.height * 0.365)))
    readonly property int cardW: Math.round(cardH * 0.667)

    // Focused game/app drives ambient backdrop & pure hero logo
    readonly property var focusedItem: {
        var list = bridge.visibleItems
        if (!list || list.length === 0) return null
        var idx = Math.max(0, Math.min(gridIndex, list.length - 1))
        return list[idx]
    }

    Connections {
        target: bridge
        function onThemeChanged() {
            Theme.themeName = bridge.themeName
        }
        function onVisibleItemsChanged() {
            if (bridge.visibleItems.length === 0) {
                win.gridIndex = 0
            } else if (win.gridIndex >= bridge.visibleItems.length) {
                win.gridIndex = bridge.visibleItems.length - 1
            }
            if (shelfList.count > 0 && win.gridIndex < shelfList.count) {
                shelfList.currentIndex = win.gridIndex
            }
        }
        function onGuideToggleRequested() {
            win.toggleGuide()
        }
        function onInputAction(actionName) {
            focusRoot.handlePadAction(actionName)
        }
    }

    Component.onCompleted: {
        Theme.themeName = bridge.themeName
        win.topbarFocusIndex = bridge.activeTabIndex
    }

    onGridIndexChanged: {
        if (shelfList.count > 0 && gridIndex >= 0 && gridIndex < shelfList.count) {
            shelfList.currentIndex = gridIndex
        }
    }

    function openGuide() {
        win.diagnosticsOpen = false
        win.guideOpen = true
        win.focusZone = "guide"
    }
    function closeGuide() {
        win.guideOpen = false
        win.focusZone = (bridge.visibleItems.length > 0) ? "grid" : "dock"
    }
    function toggleGuide() {
        if (win.guideOpen) closeGuide()
        else openGuide()
    }
    function openDiagnostics() {
        win.guideOpen = false
        win.diagnosticsOpen = true
        win.focusZone = "selfcheck"
        bridge.refreshChecks()
    }
    function closeDiagnostics() {
        win.diagnosticsOpen = false
        win.focusZone = (bridge.visibleItems.length > 0) ? "grid" : "dock"
    }
    function stepTab(delta) {
        var n = bridge.tabs.length
        if (n <= 1) return
        var next = (bridge.activeTabIndex + delta + n) % n
        bridge.selectTab(next)
        win.topbarFocusIndex = next
        win.gridIndex = 0
    }

    // Dynamic ambient full-bleed backdrop matching screenshot #bg + #scrim
    Item {
        anchors.fill: parent

        Rectangle {
            anchors.fill: parent
            gradient: Gradient {
                GradientStop { position: 0.0; color: Theme.base }
                GradientStop { position: 1.0; color: Theme.panelSolid }
            }
        }

        Image {
            id: heroBg
            anchors.fill: parent
            anchors.margins: -18
            source: (win.focusedItem && win.focusedItem.heroUrl) ? win.focusedItem.heroUrl : ""
            fillMode: Image.PreserveAspectCrop
            asynchronous: true
            cache: true
            opacity: status === Image.Ready ? 0.58 : 0.0
            Behavior on opacity { NumberAnimation { duration: 480; easing.type: Easing.OutCubic } }
        }

        // Rich atmospheric vignette scrim so artwork colors glow behind the cards
        Rectangle {
            anchors.fill: parent
            gradient: Gradient {
                orientation: Gradient.Horizontal
                GradientStop { position: 0.0; color: Qt.rgba(Theme.base.r, Theme.base.g, Theme.base.b, 0.78) }
                GradientStop { position: 0.45; color: Qt.rgba(Theme.base.r, Theme.base.g, Theme.base.b, 0.34) }
                GradientStop { position: 1.0; color: Qt.rgba(Theme.base.r, Theme.base.g, Theme.base.b, 0.46) }
            }
        }
        Rectangle {
            anchors.fill: parent
            gradient: Gradient {
                GradientStop { position: 0.0; color: Qt.rgba(Theme.base.r, Theme.base.g, Theme.base.b, 0.50) }
                GradientStop { position: 0.35; color: Qt.rgba(Theme.base.r, Theme.base.g, Theme.base.b, 0.14) }
                GradientStop { position: 0.74; color: Qt.rgba(Theme.base.r, Theme.base.g, Theme.base.b, 0.48) }
                GradientStop { position: 1.0; color: Qt.rgba(Theme.base.r, Theme.base.g, Theme.base.b, 0.88) }
            }
        }
    }

    // Root keyboard & controller focus handler
    Item {
        id: focusRoot
        anchors.fill: parent
        focus: true

        function handlePadAction(act) {
            var a = String(act || "").toLowerCase()
            if (a === "guide" || a === "home") { win.toggleGuide(); return }
            if (a === "left" || a === "dpad_left") { moveLeft(); return }
            if (a === "right" || a === "dpad_right") { moveRight(); return }
            if (a === "up" || a === "dpad_up") { moveUp(); return }
            if (a === "down" || a === "dpad_down") { moveDown(); return }
            if (a === "confirm" || a === "a") { confirmAction(); return }
            if (a === "back" || a === "b") { backAction(); return }
            if (a === "prev_tab" || a === "lb") {
                if (!win.guideOpen && !win.diagnosticsOpen) win.stepTab(-1)
                return
            }
            if (a === "next_tab" || a === "rb") {
                if (!win.guideOpen && !win.diagnosticsOpen) win.stepTab(1)
                return
            }
            if (a === "settings" || a === "start") { win.toggleGuide(); return }
        }

        function moveLeft() {
            if (win.focusZone === "guide") { guideBar.handleLeft(); return }
            if (win.focusZone === "selfcheck") { selfCheckModal.handleLeft(); return }
            if (win.focusZone === "topbar") {
                if (win.topbarFocusIndex > 0) win.topbarFocusIndex -= 1
                return
            }
            if (win.focusZone === "grid") {
                if (win.gridIndex > 0) win.gridIndex -= 1
                return
            }
            if (win.focusZone === "dock") {
                if (win.dockIndex > 0) win.dockIndex -= 1
            }
        }

        function moveRight() {
            if (win.focusZone === "guide") { guideBar.handleRight(); return }
            if (win.focusZone === "selfcheck") { selfCheckModal.handleRight(); return }
            if (win.focusZone === "topbar") {
                if (win.topbarFocusIndex < topBar.maxFocusIndex) win.topbarFocusIndex += 1
                return
            }
            if (win.focusZone === "grid") {
                if (win.gridIndex < bridge.visibleItems.length - 1) win.gridIndex += 1
                return
            }
            if (win.focusZone === "dock") {
                if (win.dockIndex < dockBar.totalCount - 1) win.dockIndex += 1
            }
        }

        function moveUp() {
            if (win.focusZone === "guide") { guideBar.handleUp(); return }
            if (win.focusZone === "selfcheck") { selfCheckModal.handleUp(); return }
            if (win.focusZone === "dock") {
                win.focusZone = (bridge.visibleItems.length > 0) ? "grid" : "topbar"
                return
            }
            if (win.focusZone === "grid") {
                win.topbarFocusIndex = bridge.activeTabIndex
                win.focusZone = "topbar"
            }
        }

        function moveDown() {
            if (win.focusZone === "guide") { guideBar.handleDown(); return }
            if (win.focusZone === "selfcheck") { selfCheckModal.handleDown(); return }
            if (win.focusZone === "topbar") {
                win.focusZone = (bridge.visibleItems.length > 0) ? "grid" : "dock"
                return
            }
            if (win.focusZone === "grid") {
                win.focusZone = "dock"
            }
        }

        function confirmAction() {
            if (win.focusZone === "guide") { guideBar.handleConfirm(); return }
            if (win.focusZone === "selfcheck") { selfCheckModal.handleConfirm(); return }
            if (win.focusZone === "topbar") {
                if (win.topbarFocusIndex >= bridge.tabs.length) {
                    win.openGuide()
                } else {
                    bridge.selectTab(win.topbarFocusIndex)
                    win.gridIndex = 0
                    if (bridge.visibleItems.length > 0) win.focusZone = "grid"
                }
                return
            }
            if (win.focusZone === "grid") {
                if (win.focusedItem && win.focusedItem.id) {
                    bridge.launchItem(win.focusedItem.id)
                } else {
                    bridge.rescanLibrary()
                }
                return
            }
            if (win.focusZone === "dock") {
                var n = bridge.dockItems.length
                if (win.dockIndex < n) {
                    var target = bridge.dockItems[win.dockIndex]
                    if (target && target.id) bridge.launchItem(target.id)
                } else if (win.dockIndex === n) {
                    win.openGuide()
                } else if (win.dockIndex === n + 1) {
                    win.openGuide()
                    bridge.checkOrInstallUpdate()
                } else if (win.dockIndex === n + 2) {
                    bridge.switchToLegacy()
                } else {
                    win.openGuide()
                }
            }
        }

        function backAction() {
            if (win.guideOpen) { win.closeGuide(); return }
            if (win.diagnosticsOpen) { win.closeDiagnostics(); return }
            if (win.focusZone === "dock" && bridge.visibleItems.length > 0) {
                win.focusZone = "grid"
            } else if (win.focusZone === "topbar" && bridge.visibleItems.length > 0) {
                win.focusZone = "grid"
            }
        }

        Keys.onLeftPressed: moveLeft()
        Keys.onRightPressed: moveRight()
        Keys.onUpPressed: moveUp()
        Keys.onDownPressed: moveDown()
        Keys.onReturnPressed: confirmAction()
        Keys.onEnterPressed: confirmAction()
        Keys.onSpacePressed: confirmAction()
        Keys.onEscapePressed: backAction()
        Keys.onBackPressed: backAction()
        Keys.onTabPressed: win.toggleGuide()
        Keys.onPressed: (event) => {
            if (event.key === Qt.Key_Q || event.key === Qt.Key_BracketLeft || event.key === Qt.Key_PageUp) {
                if (!win.guideOpen && !win.diagnosticsOpen) win.stepTab(-1)
                event.accepted = true
            } else if (event.key === Qt.Key_E || event.key === Qt.Key_BracketRight || event.key === Qt.Key_PageDown) {
                if (!win.guideOpen && !win.diagnosticsOpen) win.stepTab(1)
                event.accepted = true
            } else if (event.key === Qt.Key_G || event.key === Qt.Key_F1 || event.key === Qt.Key_Menu) {
                win.toggleGuide()
                event.accepted = true
            } else if (event.key === Qt.Key_R && !win.guideOpen && !win.diagnosticsOpen) {
                bridge.rescanLibrary()
                event.accepted = true
            }
        }

        // Pure Hero Logo (top-left, matching Balatro logo placement in screenshot — zero clutter below!)
        Item {
            id: heroLogoZone
            anchors.left: parent.left
            anchors.leftMargin: Math.round(win.width * 0.095)
            anchors.top: parent.top
            anchors.topMargin: Math.round(win.height * 0.13)
            width: Math.min(440, win.width * 0.36)
            height: 110
            opacity: win.focusZone === "topbar" ? 0.36 : 1.0
            Behavior on opacity { NumberAnimation { duration: 220 } }

            Image {
                id: heroLogoImg
                visible: Boolean(win.focusedItem && win.focusedItem.logoUrl)
                anchors.left: parent.left
                anchors.verticalCenter: parent.verticalCenter
                source: (win.focusedItem && win.focusedItem.logoUrl) ? win.focusedItem.logoUrl : ""
                width: parent.width
                height: 92
                fillMode: Image.PreserveAspectFit
                horizontalAlignment: Image.AlignLeft
                asynchronous: true
                cache: true
            }

            // Clean fallback title only when logo image is absent or still loading
            Text {
                visible: !(win.focusedItem && win.focusedItem.logoUrl && heroLogoImg.status === Image.Ready)
                anchors.left: parent.left
                anchors.verticalCenter: parent.verticalCenter
                text: win.focusedItem
                      ? win.focusedItem.title
                      : (bridge.libraryLoading ? "Loading…" : "No items in this tab")
                color: Theme.fg
                font.family: Theme.fontMain
                font.pixelSize: Math.round(Math.max(34, Math.min(54, win.height * 0.056)))
                font.weight: Font.Bold
                elide: Text.ElideRight
                width: Math.min(720, win.width * 0.6)
            }
        }

        // Vertically & horizontally centered 2:3 Game Poster Carousel (Balatro centered in spotlight!)
        ListView {
            id: shelfList
            visible: bridge.visibleItems.length > 0
            anchors.left: parent.left
            anchors.right: parent.right
            anchors.verticalCenter: parent.verticalCenter
            anchors.verticalCenterOffset: Math.round(win.height * 0.02)
            height: win.cardH + 74
            orientation: ListView.Horizontal
            spacing: Math.round(Theme.cardGap * 1.15)
            clip: false
            boundsBehavior: Flickable.StopAtBounds
            model: bridge.visibleItems
            opacity: win.focusZone === "topbar" ? 0.34 : 1.0
            Behavior on opacity { NumberAnimation { duration: 220 } }

            // Center the active/focused card smoothly in the screen just like screenshot v0.5.8__1__
            preferredHighlightBegin: Math.round((width - win.cardW) / 2)
            preferredHighlightEnd: Math.round((width + win.cardW) / 2)
            highlightRangeMode: ListView.ApplyRange
            highlightMoveDuration: 240

            delegate: GameCard {
                required property var modelData
                required property int index
                anchors.verticalCenter: parent ? parent.verticalCenter : undefined
                cardWidth: win.cardW
                cardHeight: win.cardH
                itemData: modelData
                focused: win.focusZone === "grid" && win.gridIndex === index

                onHovered: {
                    if (!win.guideOpen && !win.diagnosticsOpen) {
                        win.focusZone = "grid"
                        win.gridIndex = index
                    }
                }
                onActivated: {
                    win.focusZone = "grid"
                    win.gridIndex = index
                    bridge.launchItem(modelData.id)
                }
            }
        }

        // Honest empty state (zero fake/dummy games)
        Rectangle {
            visible: !bridge.libraryLoading && bridge.visibleItems.length === 0
            anchors.horizontalCenter: parent.horizontalCenter
            anchors.verticalCenter: parent.verticalCenter
            width: Math.min(580, parent.width - Theme.marginLeft * 2)
            height: 156
            radius: Theme.cardRadius
            color: Theme.panel
            border.width: 1
            border.color: Theme.glassBorder
            opacity: win.focusZone === "topbar" ? 0.34 : 1.0

            ColumnLayout {
                anchors.fill: parent
                anchors.margins: 24
                spacing: 12

                Text {
                    text: bridge.backendConnected
                          ? "Nothing in this tab yet."
                          : "Reading your local library config…"
                    color: Theme.fg
                    font.family: Theme.fontMain
                    font.pixelSize: 20
                    font.weight: Font.Bold
                }
                Text {
                    text: "Press Up to switch tabs, use Rescan Library in the menu, or switch back to v" + bridge.legacyVersion + " anytime."
                    color: Theme.fg2
                    font.family: Theme.fontMain
                    font.pixelSize: 14
                    wrapMode: Text.WordWrap
                    Layout.fillWidth: true
                }
                Row {
                    spacing: 12
                    Rectangle {
                        implicitWidth: 164
                        implicitHeight: 38
                        radius: 10
                        color: Theme.glass
                        border.width: 1
                        border.color: Theme.accent
                        Text {
                            anchors.centerIn: parent
                            text: "Rescan Library"
                            color: Theme.accent
                            font.family: Theme.fontMain
                            font.pixelSize: 13
                            font.weight: Font.Bold
                        }
                        MouseArea {
                            anchors.fill: parent
                            onClicked: bridge.rescanLibrary()
                        }
                    }
                    Rectangle {
                        implicitWidth: 224
                        implicitHeight: 38
                        radius: 10
                        color: Theme.glass
                        border.width: 1
                        border.color: Theme.glassBorder
                        Text {
                            anchors.centerIn: parent
                            text: "Switch Back to Old Version"
                            color: Theme.fg
                            font.family: Theme.fontMain
                            font.pixelSize: 13
                            font.weight: Font.Bold
                        }
                        MouseArea {
                            anchors.fill: parent
                            onClicked: bridge.switchToLegacy()
                        }
                    }
                }
            }
        }

        // Soft dimming veil across hero & shelf when TopBar is focused (matches screenshot v0.5.8__2__)
        Rectangle {
            anchors.fill: parent
            z: 14
            color: Qt.rgba(5 / 255, 8 / 255, 16 / 255, win.focusZone === "topbar" ? 0.56 : 0.0)
            Behavior on color { ColorAnimation { duration: 210 } }
        }

        // Auto-revealing Top Bar matching screenshot v0.5.8__2__
        TopBar {
            id: topBar
            z: 18
            anchors.top: parent.top
            anchors.left: parent.left
            anchors.right: parent.right
            tabs: bridge.tabs
            activeTabIndex: bridge.activeTabIndex
            focusTabIndex: win.topbarFocusIndex
            focusActive: win.focusZone === "topbar"
            revealed: win.focusZone === "topbar" || win.guideOpen
            clockText: bridge.clockText
            dateText: bridge.dateText
            gamepadConnected: bridge.gamepadConnected
            muted: bridge.muted
            guideOpen: win.guideOpen

            onTabSelected: (idx) => {
                win.topbarFocusIndex = idx
                bridge.selectTab(idx)
                win.gridIndex = 0
                if (bridge.visibleItems.length > 0) win.focusZone = "grid"
            }
            onAudioClicked: bridge.toggleMute()
            onSettingsRequested: win.toggleGuide()
            onPowerRequested: win.openGuide()
        }

        // Optional top-center Performance HUD pill matching screenshot (only shown when enabled in config & real telemetry available)
        Rectangle {
            visible: bridge.fpsHudEnabled && bridge.performancePillText.length > 0
            z: 22
            anchors.horizontalCenter: parent.horizontalCenter
            anchors.top: parent.top
            anchors.topMargin: 16
            implicitWidth: perfLbl.implicitWidth + 28
            implicitHeight: 30
            radius: 11
            color: Qt.rgba(10 / 255, 14 / 255, 24 / 255, 0.84)
            border.width: 1
            border.color: Qt.rgba(140 / 255, 175 / 255, 255 / 255, 0.28)

            Text {
                id: perfLbl
                anchors.centerIn: parent
                text: bridge.performancePillText
                color: Theme.fg
                font.family: Theme.fontMain
                font.pixelSize: 12
                font.weight: Font.Bold
            }
        }

        // Subtle floating status toast banner
        Rectangle {
            visible: bridge.statusMessage.length > 0 && !win.guideOpen && !win.diagnosticsOpen
            z: 28
            anchors.horizontalCenter: parent.horizontalCenter
            anchors.bottom: dockBar.top
            anchors.bottomMargin: 18
            implicitWidth: Math.min(720, toastLbl.implicitWidth + 36)
            implicitHeight: 38
            radius: 19
            color: Theme.panelSolid
            border.width: 1
            border.color: Theme.accent

            Text {
                id: toastLbl
                anchors.centerIn: parent
                text: bridge.statusMessage
                color: Theme.fg
                font.family: Theme.fontMain
                font.pixelSize: 13
                font.weight: Theme.fontWeight
                elide: Text.ElideRight
            }
        }

        // Centered floating bottom circular glass DockBar
        DockBar {
            id: dockBar
            z: 20
            anchors.horizontalCenter: parent.horizontalCenter
            anchors.bottom: parent.bottom
            anchors.bottomMargin: Math.round(Math.max(22, win.height * 0.036))
            dockItems: bridge.dockItems
            focusActive: win.focusZone === "dock"
            focusIndex: win.dockIndex
            updateAvailable: bridge.updateAvailable
            legacyVersion: bridge.legacyVersion

            onItemActivated: (idx) => {
                win.focusZone = "dock"
                win.dockIndex = idx
                var target = bridge.dockItems[idx]
                if (target && target.id) bridge.launchItem(target.id)
            }
            onGuideRequested: win.toggleGuide()
            onUpdateRequested: {
                win.openGuide()
                bridge.checkOrInstallUpdate()
            }
            onSwitchLegacyRequested: bridge.switchToLegacy()
        }

        // Slide-in Native Quick Guide Bar
        GuideBar {
            id: guideBar
            z: 40
            open: win.guideOpen
            side: bridge.guideSide
            drawerWidth: bridge.guideWidth
            versionText: bridge.version
            legacyVersion: bridge.legacyVersion
            statusMessage: bridge.statusMessage
            volume: bridge.volume
            muted: bridge.muted
            wifiAvailable: bridge.wifiAvailable
            wifiEnabled: bridge.wifiEnabled
            bluetoothAvailable: bridge.bluetoothAvailable
            bluetoothEnabled: bridge.bluetoothEnabled
            gameModeEnabled: bridge.gameModeEnabled
            appRunning: bridge.appRunning
            runningTitle: bridge.runningTitle
            updateBusy: bridge.updateBusy
            updateAvailable: bridge.updateAvailable
            updateButtonLabel: bridge.updateButtonLabel

            onCloseRequested: win.closeGuide()
            onResumeAppRequested: bridge.resumeRunningApp()
            onStopAppRequested: bridge.stopRunningApp()
            onToggleMuteRequested: bridge.toggleMute()
            onVolumeStepRequested: (delta) => bridge.stepVolume(delta)
            onToggleWifiRequested: bridge.toggleWifi()
            onToggleBluetoothRequested: bridge.toggleBluetooth()
            onToggleGameModeRequested: bridge.toggleGameMode()
            onCycleThemeRequested: bridge.cycleTheme()
            onRescanRequested: bridge.rescanLibrary()
            onUpdateRequested: bridge.checkOrInstallUpdate()
            onSwitchLegacyRequested: bridge.switchToLegacy()
            onDiagnosticsRequested: win.openDiagnostics()
            onPowerRequested: (act) => bridge.powerAction(act)
        }

        // Optional secondary System Diagnostics overlay (opened ONLY from Guide Bar menu)
        Rectangle {
            visible: win.diagnosticsOpen
            anchors.fill: parent
            z: 50
            color: Qt.rgba(Theme.base.r, Theme.base.g, Theme.base.b, 0.96)

            ColumnLayout {
                anchors.fill: parent
                anchors.margins: 48
                spacing: 16

                RowLayout {
                    Layout.fillWidth: true
                    Text {
                        text: "System Diagnostics"
                        color: Theme.fg
                        font.family: Theme.fontMain
                        font.pixelSize: 28
                        font.weight: Font.Bold
                    }
                    Item { Layout.fillWidth: true }
                    Rectangle {
                        implicitWidth: 110
                        implicitHeight: 40
                        radius: 10
                        color: Theme.glass
                        border.width: 1
                        border.color: Theme.accent
                        Text {
                            anchors.centerIn: parent
                            text: "Back (B)"
                            color: Theme.fg
                            font.family: Theme.fontMain
                            font.pixelSize: 14
                            font.weight: Font.Bold
                        }
                        MouseArea {
                            anchors.fill: parent
                            onClicked: win.closeDiagnostics()
                        }
                    }
                }

                SelfCheckView {
                    id: selfCheckModal
                    Layout.fillWidth: true
                    Layout.fillHeight: true
                    active: win.focusZone === "selfcheck"
                    checks: bridge.checks
                    summary: bridge.summary
                    statusMessage: bridge.statusMessage
                    onRefreshRequested: bridge.refreshChecks()
                    onTestOverlayRequested: bridge.launchTestOverlay()
                    onFocusTopBarRequested: win.closeDiagnostics()
                }
            }
        }

        // Subtle bottom-right shell indicator so it's always obvious you're on the Native Shell
        Rectangle {
            id: shellModeBadge
            visible: !win.diagnosticsOpen
            anchors.right: parent.right
            anchors.bottom: parent.bottom
            anchors.rightMargin: 22
            anchors.bottomMargin: 18
            z: 18
            implicitWidth: shellModeText.implicitWidth + 18
            implicitHeight: shellModeText.implicitHeight + 8
            radius: 8
            color: Qt.rgba(0.03, 0.05, 0.09, 0.48)
            border.width: 1
            border.color: Qt.rgba(1, 1, 1, 0.14)

            Text {
                id: shellModeText
                anchors.centerIn: parent
                text: "Native Shell"
                color: Qt.rgba(0.88, 0.94, 1.0, 0.72)
                font.family: Theme.fontMain
                font.pixelSize: 12
                font.weight: Font.Medium
            }
        }
    }
}
