import QtQuick
import QtQuick.Layouts
import QtQuick.Window
import "../tokens"

// BuildSlateOS Native v0.8.7 Home Shell + Quick Guide Bar.
// Connects directly to the existing v0.7.41 launcher.py backend & config.json
// so real Steam, GOG, Epic, emulator, streaming, and custom games/apps appear immediately.
// Visual tokens match v0.7.41 1:1 via Theme.qml.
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

    // Focused game/app drives hero backdrop, title, metadata & logo
    readonly property var focusedItem: {
        var list = bridge.visibleItems
        if (!list || list.length === 0) return null
        var idx = Math.max(0, Math.min(gridIndex, list.length - 1))
        return list[idx]
    }

    // Keep theme synced with user's v0.7.41 config.json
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
                shelfList.positionViewAtIndex(win.gridIndex, ListView.Contain)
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

    // Dynamic ambient hero backdrop matching v0.7.41 (#bg + .hero + #scrim)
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
            source: (win.focusedItem && win.focusedItem.heroUrl) ? win.focusedItem.heroUrl : ""
            fillMode: Image.PreserveAspectCrop
            asynchronous: true
            cache: true
            opacity: status === Image.Ready ? 0.56 : 0.0
            Behavior on opacity { NumberAnimation { duration: 480; easing.type: Easing.OutCubic } }
        }

        // Left-to-right obsidian scrim matching styles.css #scrim
        Rectangle {
            anchors.fill: parent
            gradient: Gradient {
                orientation: Gradient.Horizontal
                GradientStop { position: 0.0; color: Qt.rgba(Theme.base.r, Theme.base.g, Theme.base.b, 0.92) }
                GradientStop { position: 0.55; color: Qt.rgba(Theme.base.r, Theme.base.g, Theme.base.b, 0.48) }
                GradientStop { position: 1.0; color: Qt.rgba(Theme.base.r, Theme.base.g, Theme.base.b, 0.25) }
            }
        }

        // Bottom vertical scrim for crisp shelf & dock contrast
        Rectangle {
            anchors.fill: parent
            gradient: Gradient {
                GradientStop { position: 0.0; color: Qt.rgba(Theme.base.r, Theme.base.g, Theme.base.b, 0.48) }
                GradientStop { position: 0.35; color: "transparent" }
                GradientStop { position: 0.72; color: Qt.rgba(Theme.base.r, Theme.base.g, Theme.base.b, 0.65) }
                GradientStop { position: 1.0; color: Qt.rgba(Theme.base.r, Theme.base.g, Theme.base.b, 0.94) }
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
                if (win.gridIndex > 0) {
                    win.gridIndex -= 1
                    shelfList.positionViewAtIndex(win.gridIndex, ListView.Contain)
                }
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
                // Allow moving across all tabs + right-hand Menu button
                if (win.topbarFocusIndex < bridge.tabs.length) win.topbarFocusIndex += 1
                return
            }
            if (win.focusZone === "grid") {
                if (win.gridIndex < bridge.visibleItems.length - 1) {
                    win.gridIndex += 1
                    shelfList.positionViewAtIndex(win.gridIndex, ListView.Contain)
                }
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
                    bridge.checkOrInstallUpdate()
                } else {
                    bridge.switchToLegacy()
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

        // Top Bar with bumper tabs
        TopBar {
            id: topBar
            anchors.top: parent.top
            anchors.left: parent.left
            anchors.right: parent.right
            anchors.topMargin: 12
            tabs: bridge.tabs
            activeTabIndex: bridge.activeTabIndex
            focusTabIndex: win.topbarFocusIndex
            focusActive: win.focusZone === "topbar"
            clockText: bridge.clockText
            dateText: bridge.dateText
            wifiAvailable: bridge.wifiAvailable
            wifiEnabled: bridge.wifiEnabled
            bluetoothAvailable: bridge.bluetoothAvailable
            bluetoothEnabled: bridge.bluetoothEnabled
            muted: bridge.muted
            volume: bridge.volume
            guideOpen: win.guideOpen
            versionText: bridge.version

            onTabSelected: (idx) => {
                win.topbarFocusIndex = idx
                bridge.selectTab(idx)
                win.gridIndex = 0
                if (bridge.visibleItems.length > 0) win.focusZone = "grid"
            }
            onGuideRequested: win.toggleGuide()
        }

        // Hero Game / App Spotlight Info matching #info
        ColumnLayout {
            id: heroSection
            anchors.left: parent.left
            anchors.right: parent.right
            anchors.top: topBar.bottom
            anchors.topMargin: 34
            anchors.leftMargin: Theme.marginLeft
            anchors.rightMargin: Theme.marginLeft
            spacing: 10

            // Optional transparent PNG logo from backend
            Image {
                visible: Boolean(win.focusedItem && win.focusedItem.logoUrl) && status === Image.Ready
                source: (win.focusedItem && win.focusedItem.logoUrl) ? win.focusedItem.logoUrl : ""
                Layout.maximumWidth: 420
                Layout.preferredHeight: 88
                fillMode: Image.PreserveAspectFit
                horizontalAlignment: Image.AlignLeft
                asynchronous: true
                cache: true
            }

            // Crisp title heading when no logo is available
            Text {
                visible: !(win.focusedItem && win.focusedItem.logoUrl)
                text: win.focusedItem
                      ? win.focusedItem.title
                      : (bridge.libraryLoading ? "Loading your library…" : "No items in this tab")
                color: Theme.fg
                font.family: Theme.fontMain
                font.pixelSize: Theme.hudHeroInfoFontSize
                font.weight: Font.Bold
                elide: Text.ElideRight
                Layout.fillWidth: true
                Layout.maximumWidth: 880
            }

            // Metadata chips row (source, playtime, running status, A to Launch)
            Row {
                spacing: 12
                visible: Boolean(win.focusedItem)

                Rectangle {
                    implicitWidth: srcChip.implicitWidth + 18
                    implicitHeight: 26
                    radius: 8
                    color: Theme.glass
                    border.width: 1
                    border.color: Theme.glassBorder
                    Text {
                        id: srcChip
                        anchors.centerIn: parent
                        text: win.focusedItem ? String(win.focusedItem.source || "").toUpperCase() : ""
                        color: Theme.accent
                        font.family: Theme.fontMain
                        font.pixelSize: 11
                        font.weight: Font.Bold
                    }
                }

                Text {
                    anchors.verticalCenter: parent.verticalCenter
                    visible: Boolean(win.focusedItem && win.focusedItem.playtime)
                    text: win.focusedItem ? win.focusedItem.playtime : ""
                    color: Theme.fg2
                    font.family: Theme.fontMain
                    font.pixelSize: 14
                    font.weight: Theme.fontWeight
                }

                Text {
                    anchors.verticalCenter: parent.verticalCenter
                    visible: Boolean(win.focusedItem && win.focusedItem.running)
                    text: "● Running"
                    color: Theme.statusPass
                    font.family: Theme.fontMain
                    font.pixelSize: 14
                    font.weight: Font.Bold
                }

                Text {
                    anchors.verticalCenter: parent.verticalCenter
                    text: "Press A / Enter to Launch"
                    color: Theme.fg2
                    font.family: Theme.fontMain
                    font.pixelSize: 13
                }
            }

            Text {
                visible: Boolean(win.focusedItem && win.focusedItem.description)
                text: win.focusedItem ? win.focusedItem.description : ""
                color: Theme.fg2
                font.family: Theme.fontMain
                font.pixelSize: 15
                font.weight: Font.Normal
                wrapMode: Text.WordWrap
                maximumLineCount: 2
                elide: Text.ElideRight
                Layout.maximumWidth: 680
            }
        }

        // Main horizontal Game / App Shelf matching v0.7.41 #shelves
        ListView {
            id: shelfList
            visible: bridge.visibleItems.length > 0
            anchors.left: parent.left
            anchors.right: parent.right
            anchors.bottom: dockBar.top
            anchors.bottomMargin: 36
            height: Theme.cardHeight + 84
            orientation: ListView.Horizontal
            spacing: Theme.cardGap
            leftMargin: Theme.marginLeft
            rightMargin: Theme.marginLeft
            clip: false
            boundsBehavior: Flickable.StopAtBounds
            model: bridge.visibleItems

            delegate: GameCard {
                required property var modelData
                required property int index
                anchors.verticalCenter: parent ? parent.verticalCenter : undefined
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
            anchors.left: parent.left
            anchors.leftMargin: Theme.marginLeft
            anchors.bottom: dockBar.top
            anchors.bottomMargin: 52
            width: Math.min(620, parent.width - Theme.marginLeft * 2)
            height: 164
            radius: Theme.cardRadius
            color: Theme.panel
            border.width: 1
            border.color: Theme.glassBorder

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
                    text: "Switch tabs with LB / RB, press Rescan Library in the Menu, or open v" + bridge.legacyVersion + " anytime to add games and apps."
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

        // Subtle status toast banner
        Rectangle {
            visible: bridge.statusMessage.length > 0 && !win.guideOpen && !win.diagnosticsOpen
            anchors.horizontalCenter: parent.horizontalCenter
            anchors.top: topBar.bottom
            anchors.topMargin: 8
            implicitWidth: Math.min(720, toastLbl.implicitWidth + 36)
            implicitHeight: 38
            radius: 19
            color: Theme.panelSolid
            border.width: 1
            border.color: Theme.accent
            z: 25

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

        // Centered floating bottom Dock matching #dock
        DockBar {
            id: dockBar
            anchors.horizontalCenter: parent.horizontalCenter
            anchors.bottom: parent.bottom
            anchors.bottomMargin: 24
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
    }
}
