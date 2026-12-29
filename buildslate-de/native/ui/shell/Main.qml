import QtQuick
import QtQuick.Layouts
import QtQuick.Window
import tokens 1.0

Window {
    id: win
    visible: true
    visibility: Window.FullScreen
    width: Screen.width > 0 ? Screen.width : 1920
    height: Screen.height > 0 ? Screen.height : 1080
    minimumWidth: 960
    minimumHeight: 540
    title: "BuildSlateOS"
    color: Theme.base

    // Responsive scale relative to 1080p baseline (1920x1080 -> 1.0)
    readonly property real uiScale: Math.max(0.72, Math.min(1.85, Math.min(width / 1920.0, height / 1080.0)))

    // Focus zones: "topbar" | "carousel" | "dock"
    property string focusZone: "carousel"
    property int focusedCardIndex: 0
    property int topBarFocusIndex: 0
    property int dockFocusIndex: 0

    // Overlays / Modals
    property bool splashActive: true
    property bool guideOpen: false
    property bool powerModalOpen: false
    property bool detailsModalOpen: false
    property var detailsItem: ({})
    property bool settingsModalOpen: false
    property bool diagnosticsOpen: false
    property double lastRaiseOrSyncMs: 0

    readonly property var items: bridge ? bridge.visibleItems : []
    readonly property var currentItem: (items && items.length > 0 && focusedCardIndex >= 0 && focusedCardIndex < items.length)
                                       ? items[focusedCardIndex]
                                       : ({})
    readonly property color currentAccentBg: currentItem.color ? currentItem.color : "#334155"

    function sfx(kind) {
        if (bridge) bridge.playSfx(kind)
    }

    // Sync live UI tokens from backend config
    function syncTokens() {
        if (bridge && bridge.uiTokens) {
            Theme.applyUiTokens(bridge.uiTokens)
        } else if (bridge) {
            Theme.themeName = bridge.themeName
        }
    }

    Component.onCompleted: syncTokens()

    function openGuideLocal(openFlag) {
        var next = Boolean(openFlag)
        if (next) {
            powerModalOpen = false
            detailsModalOpen = false
            settingsModalOpen = false
            diagnosticsOpen = false
            guideBar.focusedIndex = 0
            sfx("confirm")
            if (bridge) bridge.refreshAppAudio()
            guideOpen = true
            guideHostWin.showFullScreen()
            guideHostWin.raise()
            guideHostWin.requestActivate()
            guideKeyRoot.forceActiveFocus()
        } else {
            if (guideOpen) sfx("back")
            guideOpen = false
            guideHostWin.hide()
        }
        if (bridge) bridge.notifyGuideOpen(next)
    }

    function raiseHomeWindow() {
        lastRaiseOrSyncMs = Date.now()
        if (visibility === Window.Minimized) visibility = Window.FullScreen
        showFullScreen()
        raise()
        requestActivate()
        keyRoot.forceActiveFocus()
    }

    function toggleGuideFromKeyboard() {
        if (splashActive) {
            splashOverlay.skipNow()
        }
        if (bridge && bridge.backendConnected) {
            bridge.toggleGuideAuthoritative()
        } else {
            openGuideLocal(!guideOpen)
        }
    }

    onActiveChanged: {
        if (!active) {
            keyRoot.metaSoloPending = false
            keyRoot.metaPressedAt = 0
        }
    }

    function openDetailsForCurrent() {
        if (!currentItem || !currentItem.id) return
        sfx("confirm")
        if (String(currentItem.type || "") === "app") {
            bridge.launchItem(String(currentItem.id))
            return
        }
        detailsItem = currentItem
        detailsModal.focusedBtn = 0
        detailsModalOpen = true
        if (bridge) bridge.fetchGameDetails(String(currentItem.id))
    }

    function openSettingsModal() {
        sfx("confirm")
        guideOpen = false
        if (bridge) bridge.notifyGuideOpen(false)
        powerModalOpen = false
        detailsModalOpen = false
        diagnosticsOpen = false
        settingsModal.sidebarFocused = true
        settingsModal.cardIndex = 0
        settingsModalOpen = true
    }

    function openPowerModal() {
        sfx("confirm")
        guideOpen = false
        if (bridge) bridge.notifyGuideOpen(false)
        detailsModalOpen = false
        settingsModalOpen = false
        diagnosticsOpen = false
        powerModal.resetState()
        powerModalOpen = true
    }

    Connections {
        target: bridge

        function onThemeChanged() {
            win.syncTokens()
            scrimCanvas.requestPaint()
        }

        function onVisibleItemsChanged() {
            if (win.items.length === 0) {
                win.focusedCardIndex = 0
            } else if (win.focusedCardIndex >= win.items.length) {
                win.focusedCardIndex = win.items.length - 1
            }
            if (win.detailsModalOpen && win.detailsItem && win.detailsItem.id) {
                for (var i = 0; i < win.items.length; i++) {
                    if (win.items[i].id === win.detailsItem.id) {
                        win.detailsItem = win.items[i]
                        break
                    }
                }
            }
            scrimCanvas.requestPaint()
        }

        function onGuideStateSyncRequested(isOpen, openSettingsFlag) {
            win.lastRaiseOrSyncMs = Date.now()
            keyRoot.metaSoloPending = false
            keyRoot.metaPressedAt = 0
            win.guideOpen = Boolean(isOpen)
            if (win.guideOpen) {
                win.powerModalOpen = false
                win.detailsModalOpen = false
                win.settingsModalOpen = false
                win.diagnosticsOpen = false
                guideBar.focusedIndex = 0
                // Float translucent Quick Guide window on top so running games stay visible behind it (no Home Page flash!)
                guideHostWin.showFullScreen()
                guideHostWin.raise()
                guideHostWin.requestActivate()
                guideKeyRoot.forceActiveFocus()
                win.sfx("confirm")
                if (bridge) bridge.refreshAppAudio()
            } else if (openSettingsFlag) {
                guideHostWin.hide()
                win.raiseHomeWindow()
                win.openSettingsModal()
            } else {
                guideHostWin.hide()
                win.sfx("back")
            }
        }

        function onWindowRaiseRequested() {
            win.lastRaiseOrSyncMs = Date.now()
            keyRoot.metaSoloPending = false
            keyRoot.metaPressedAt = 0
            if (win.visibility === Window.Minimized) win.visibility = Window.FullScreen
            win.showFullScreen()
            win.raise()
            win.requestActivate()
            keyRoot.forceActiveFocus()
        }

        function onWindowMinimizeRequested() {
            // Never minimize the desktop shell window (prevents black screen when exiting apps);
            // keep it mapped fullscreen behind the running app with lower().
            if (!win.guideOpen) {
                win.lower()
            }
        }

        function onGuideToggleRequested() {
            win.openGuideLocal(!win.guideOpen)
        }

        function onInputAction(act) {
            win.handleAction(act)
        }

        function onVolumeOsdRequested(label, volPct, isMuted) {
            volumeOsd.showVolume(String(label || "Master Volume"), Number(volPct), Boolean(isMuted))
        }
    }

    onCurrentAccentBgChanged: scrimCanvas.requestPaint()
    onWidthChanged: scrimCanvas.requestPaint()
    onHeightChanged: scrimCanvas.requestPaint()

    function clampCarouselIndex(idx) {
        if (!items || items.length === 0) return 0
        return Math.max(0, Math.min(items.length - 1, idx))
    }

    function activateTopBarFocused() {
        var tabCount = bridge ? bridge.tabs.length : 0
        sfx("confirm")
        if (topBarFocusIndex >= 0 && topBarFocusIndex < tabCount) {
            bridge.selectTab(topBarFocusIndex)
            focusedCardIndex = 0
            focusZone = "carousel"
        } else if (topBarFocusIndex === tabCount) {
            openGuideLocal(!guideOpen)
        } else if (topBarFocusIndex === tabCount + 1) {
            openSettingsModal()
        } else if (topBarFocusIndex === tabCount + 2) {
            openPowerModal()
        }
    }

    function activateDockFocused() {
        var pinned = bridge ? bridge.dockItems : []
        var stores = bridge ? bridge.dockStorefronts : []
        sfx("confirm")
        if (dockFocusIndex < pinned.length) {
            bridge.launchItem(String(pinned[dockFocusIndex].id || ""))
            focusZone = "carousel"
        } else if (dockFocusIndex < pinned.length + stores.length) {
            var st = stores[dockFocusIndex - pinned.length]
            bridge.activateStorefront(String(st.id || ""))
            focusedCardIndex = 0
            focusZone = "carousel"
        } else if (dockFocusIndex === pinned.length + stores.length) {
            bridge.rescanLibrary()
            focusZone = "carousel"
        } else {
            openSettingsModal()
        }
    }

    function handleAction(act) {
        if (!act) return
        if (splashActive) {
            if (act === "confirm" || act === "accept" || act === "back" || act === "cancel" || act === "guide") {
                splashOverlay.skipNow()
            }
            return
        }
        if (bridge && bridge.launchOverlayOpen) {
            if (act === "left" || act === "right") { launchOverlay.moveFocus(act === "right" ? 1 : -1); sfx("move") }
            else if (act === "confirm" || act === "accept") { sfx("confirm"); launchOverlay.triggerFocused() }
            else if (act === "back" || act === "cancel") { sfx("back"); bridge.dismissLaunchOverlay() }
            return
        }
        if (act === "guide" || act === "menu") {
            openGuideLocal(!guideOpen)
            return
        }

        // Priority modal routing
        if (diagnosticsOpen) {
            if (act === "back" || act === "cancel") { sfx("back"); diagnosticsOpen = false }
            return
        }
        if (powerModalOpen) {
            if (act === "back" || act === "cancel") { sfx("back"); powerModal.handleBack() }
            else if (act === "left" || act === "up") { sfx("move"); powerModal.moveFocus(-1) }
            else if (act === "right" || act === "down") { sfx("move"); powerModal.moveFocus(1) }
            else if (act === "confirm" || act === "accept") { sfx("confirm"); powerModal.triggerFocused() }
            return
        }
        if (settingsModalOpen) {
            if (act === "back" || act === "cancel") settingsModal.handleBack()
            else if (act === "lb") settingsModal.switchCategory(-1)
            else if (act === "rb") settingsModal.switchCategory(1)
            else if (act === "up") settingsModal.moveVertical(-1)
            else if (act === "down") settingsModal.moveVertical(1)
            else if (act === "left") settingsModal.moveHorizontal(-1)
            else if (act === "right") settingsModal.moveHorizontal(1)
            else if (act === "confirm" || act === "accept") settingsModal.triggerFocused()
            return
        }
        if (detailsModalOpen) {
            if (act === "back" || act === "cancel") { sfx("back"); detailsModal.handleBack() }
            else if (act === "lb") detailsModal.switchOptionsTab(-1)
            else if (act === "rb") detailsModal.switchOptionsTab(1)
            else if (act === "left") detailsModal.moveFocus(-1)
            else if (act === "right") detailsModal.moveFocus(1)
            else if (act === "confirm" || act === "accept") detailsModal.triggerFocused()
            return
        }
        if (guideOpen) {
            if (act === "back" || act === "cancel") { guideBar.handleBack(); return }
            if (act === "lb") { guideBar.moveTab(-1); return }
            if (act === "rb") { guideBar.moveTab(1); return }
            if (act === "up") { guideBar.moveFocus(-1); return }
            if (act === "down") { guideBar.moveFocus(1); return }
            if (act === "left") { guideBar.adjustHorizontal(-1); return }
            if (act === "right") { guideBar.adjustHorizontal(1); return }
            if (act === "confirm" || act === "accept") { guideBar.triggerFocused(); return }
            return
        }

        // Bumper tab switching anywhere on home
        if (act === "lb" || act === "rb") {
            var count = bridge ? bridge.tabs.length : 0
            if (count > 0) {
                var nextIdx = (bridge.activeTabIndex + (act === "rb" ? 1 : -1) + count) % count
                bridge.selectTab(nextIdx)
                focusedCardIndex = 0
                topBarFocusIndex = nextIdx
                sfx("move")
            }
            return
        }

        if (focusZone === "carousel") {
            if (act === "left") {
                var prevC = focusedCardIndex
                focusedCardIndex = clampCarouselIndex(focusedCardIndex - 1)
                if (focusedCardIndex !== prevC) sfx("move")
            } else if (act === "right") {
                var prevR = focusedCardIndex
                focusedCardIndex = clampCarouselIndex(focusedCardIndex + 1)
                if (focusedCardIndex !== prevR) sfx("move")
            } else if (act === "up") {
                topBarFocusIndex = bridge ? bridge.activeTabIndex : 0
                focusZone = "topbar"
                sfx("move")
            } else if (act === "down") {
                dockFocusIndex = Math.min(dockFocusIndex, Math.max(0, dockBar.totalCount - 1))
                focusZone = "dock"
                sfx("move")
            } else if (act === "confirm" || act === "accept" || act === "details" || act === "y") {
                openDetailsForCurrent()
            } else if (act === "back" || act === "cancel") {
                openGuideLocal(true)
            }
        } else if (focusZone === "topbar") {
            var topMax = (bridge ? bridge.tabs.length : 0) + 2 // + Quick Guide + Settings + Power
            if (act === "left") { topBarFocusIndex = Math.max(0, topBarFocusIndex - 1); sfx("move") }
            else if (act === "right") { topBarFocusIndex = Math.min(topMax, topBarFocusIndex + 1); sfx("move") }
            else if (act === "down" || act === "back" || act === "cancel") { focusZone = "carousel"; sfx("back") }
            else if (act === "confirm" || act === "accept") activateTopBarFocused()
        } else if (focusZone === "dock") {
            if (act === "left") { dockFocusIndex = Math.max(0, dockFocusIndex - 1); sfx("move") }
            else if (act === "right") { dockFocusIndex = Math.min(Math.max(0, dockBar.totalCount - 1), dockFocusIndex + 1); sfx("move") }
            else if (act === "up" || act === "back" || act === "cancel") { focusZone = "carousel"; sfx("back") }
            else if (act === "confirm" || act === "accept") activateDockFocused()
        }
    }

    // Root keyboard focus handler (gamepad + keyboard parity)
    Item {
        id: keyRoot
        anchors.fill: parent
        focus: true
        property bool metaSoloPending: false
        property double metaPressedAt: 0

        function isSuperKey(k) {
            return k === Qt.Key_Meta || k === Qt.Key_Super_L || k === Qt.Key_Super_R
        }

        Keys.onPressed: function(event) {
            if (isSuperKey(event.key)) {
                if (!event.isAutoRepeat) {
                    var otherMods = event.modifiers & (Qt.ControlModifier | Qt.AltModifier | Qt.ShiftModifier)
                    if (!otherMods) {
                        metaSoloPending = true
                        metaPressedAt = Date.now()
                    } else {
                        metaSoloPending = false
                    }
                }
                event.accepted = true
                return
            }

            // Any other key pressed while Super/Meta is held cancels bare-Super tap
            metaSoloPending = false

            if ((event.key === Qt.Key_G && (event.modifiers & (Qt.MetaModifier | Qt.ControlModifier)))
                || (event.key === Qt.Key_Home && (event.modifiers & Qt.AltModifier))) {
                win.toggleGuideFromKeyboard()
                event.accepted = true
                return
            }

            // When typing inside a Game Options TextInput, let normal keys pass through cleanly
            if (win.detailsModalOpen && detailsModal.textInputFocused) {
                if (event.key === Qt.Key_Escape) {
                    detailsModal.clearTextFocus()
                    keyRoot.forceActiveFocus()
                    event.accepted = true
                }
                return
            }

            if (event.key === Qt.Key_Left) { win.handleAction("left"); event.accepted = true }
            else if (event.key === Qt.Key_Right) { win.handleAction("right"); event.accepted = true }
            else if (event.key === Qt.Key_Up) { win.handleAction("up"); event.accepted = true }
            else if (event.key === Qt.Key_Down) { win.handleAction("down"); event.accepted = true }
            else if (event.key === Qt.Key_Return || event.key === Qt.Key_Enter || event.key === Qt.Key_Space) {
                win.handleAction("confirm"); event.accepted = true
            } else if (event.key === Qt.Key_Escape || event.key === Qt.Key_Backspace) {
                win.handleAction("back"); event.accepted = true
            } else if (event.key === Qt.Key_Q || event.key === Qt.Key_PageUp) {
                win.handleAction("lb"); event.accepted = true
            } else if (event.key === Qt.Key_E || event.key === Qt.Key_PageDown) {
                win.handleAction("rb"); event.accepted = true
            } else if (event.key === Qt.Key_G || event.key === Qt.Key_Tab || event.key === Qt.Key_F1) {
                win.openGuideLocal(!win.guideOpen); event.accepted = true
            }
        }

        Keys.onReleased: function(event) {
            if (isSuperKey(event.key)) {
                var wasSolo = metaSoloPending
                var elapsed = Date.now() - metaPressedAt
                var sinceRaise = Date.now() - win.lastRaiseOrSyncMs
                metaSoloPending = false
                metaPressedAt = 0
                // Suppress local release toggle if kernel evdev/SIGUSR1 just raised/synced the window
                if (wasSolo && elapsed >= 0 && elapsed <= 1250 && sinceRaise >= 950) {
                    win.toggleGuideFromKeyboard()
                }
                event.accepted = true
            }
        }

        // ==================== LAYER 1: #bg (Hero Artwork + Ambient Tint) ====================
        Item {
            id: bgLayer
            anchors.fill: parent
            z: 0

            // Base vertical gradient: linear-gradient(180deg, --base, color-mix(--c 14%, --base))
            Rectangle {
                anchors.fill: parent
                gradient: Gradient {
                    GradientStop { position: 0.0; color: Theme.base }
                    GradientStop { position: 1.0; color: Theme.mixColor(win.currentAccentBg, Theme.base, 0.14, 1.0) }
                }
            }

            // Full-bleed hero artwork (#bg .hero: inset: -24px; opacity: 1)
            Image {
                id: heroImg
                anchors.fill: parent
                anchors.margins: -Math.round(24 * win.uiScale)
                source: String(win.currentItem.heroUrl || win.currentItem.gridUrl || "")
                fillMode: Image.PreserveAspectCrop
                asynchronous: true
                smooth: true
                opacity: status === Image.Ready ? 1.0 : 0.0
                Behavior on opacity { NumberAnimation { duration: 420; easing.type: Easing.OutCubic } }
            }

            // Exact 3-layer #scrim + radial ambient tint (matches styles.css lines 178-199 1:1)
            Canvas {
                id: scrimCanvas
                anchors.fill: parent
                renderStrategy: Canvas.Cooperative

                onPaint: {
                    var ctx = getContext("2d")
                    var w = width
                    var h = height
                    if (w <= 0 || h <= 0) return
                    ctx.clearRect(0, 0, w, h)

                    var cAcc = Qt.color(win.currentAccentBg)
                    var cBase = Qt.color(Theme.base)
                    var radAmbient = ctx.createRadialGradient(w * 0.72, h * 0.22, 0, w * 0.72, h * 0.22, Math.max(w * 0.58, h * 0.70))
                    var ambAlpha = heroImg.status === Image.Ready ? 0.14 : 0.34
                    radAmbient.addColorStop(0.0, Qt.rgba(cAcc.r, cAcc.g, cAcc.b, ambAlpha))
                    radAmbient.addColorStop(0.7, Qt.rgba(cAcc.r, cAcc.g, cAcc.b, 0.0))
                    ctx.fillStyle = radAmbient
                    ctx.fillRect(0, 0, w, h)

                    var dim = Theme.bgDim
                    var vigCol = Theme.isLight ? Qt.rgba(0.95, 0.96, 0.98, 1.0) : Qt.rgba(0, 0, 0, 1.0)
                    var radVig = ctx.createRadialGradient(w * 0.70, h * 0.25, 0, w * 0.70, h * 0.25, Math.max(w, h) * 0.85)
                    radVig.addColorStop(0.0, Qt.rgba(vigCol.r, vigCol.g, vigCol.b, dim * 0.45))
                    radVig.addColorStop(0.85, Qt.rgba(vigCol.r, vigCol.g, vigCol.b, dim))
                    radVig.addColorStop(1.0, Qt.rgba(vigCol.r, vigCol.g, vigCol.b, dim))
                    ctx.fillStyle = radVig
                    ctx.fillRect(0, 0, w, h)

                    var hGrad = ctx.createLinearGradient(0, 0, w, 0)
                    hGrad.addColorStop(0.0, Qt.rgba(cBase.r, cBase.g, cBase.b, 0.88))
                    hGrad.addColorStop(0.55, Qt.rgba(cBase.r, cBase.g, cBase.b, 0.42))
                    hGrad.addColorStop(1.0, Qt.rgba(cBase.r, cBase.g, cBase.b, 0.0))
                    ctx.fillStyle = hGrad
                    ctx.fillRect(0, 0, w, h)

                    var vGrad = ctx.createLinearGradient(0, h, 0, h * 0.50)
                    vGrad.addColorStop(0.0, Qt.rgba(cBase.r, cBase.g, cBase.b, 0.92))
                    vGrad.addColorStop(1.0, Qt.rgba(cBase.r, cBase.g, cBase.b, 0.0))
                    ctx.fillStyle = vGrad
                    ctx.fillRect(0, h * 0.45, w, h * 0.55)
                }
            }
        }

        // ==================== LAYER 2: #ui (Unified Scaling Container for #info + Centered Carousel) ====================
        Item {
            id: uiCanvas
            anchors.fill: parent
            z: 3
            scale: (win.focusZone === "topbar" || win.focusZone === "dock") ? 0.92 : 1.0
            Behavior on scale { NumberAnimation { duration: 420; easing.type: Easing.OutCubic } }

            // #info (top: clamp(104, 13.4vh, 160), left: clamp(64, 9.5vw, 196))
            Item {
                id: heroInfo
                x: Math.max(64, Math.min(196, Math.round(win.width * 0.095)))
                y: Math.max(104, Math.min(160, Math.round(win.height * 0.134)))
                width: Math.min(Math.round(560 * win.uiScale), win.width - x - Math.round(64 * win.uiScale))
                height: Math.round(118 * win.uiScale)
                opacity: win.focusZone === "dock" ? 0.0 : 1.0
                Behavior on opacity { NumberAnimation { duration: 240; easing.type: Easing.OutCubic } }

                Image {
                    id: heroLogoImg
                    anchors.left: parent.left
                    anchors.bottom: heroMetaRow.top
                    anchors.bottomMargin: Math.round(8 * win.uiScale)
                    width: Math.min(parent.width, Math.round(440 * win.uiScale))
                    height: Math.round(92 * win.uiScale)
                    source: String(win.currentItem.logoUrl || "")
                    fillMode: Image.PreserveAspectFit
                    horizontalAlignment: Image.AlignLeft
                    verticalAlignment: Image.AlignBottom
                    asynchronous: true
                    smooth: true
                }

                Text {
                    visible: heroLogoImg.status !== Image.Ready
                    anchors.left: parent.left
                    anchors.right: parent.right
                    anchors.bottom: heroMetaRow.top
                    anchors.bottomMargin: Math.round(6 * win.uiScale)
                    text: String(win.currentItem.title || (bridge && bridge.libraryLoading ? "Loading library…" : "BuildSlateOS"))
                    color: Theme.fg
                    font.family: Theme.fontFamily
                    font.pixelSize: Math.round(56 * win.uiScale)
                    font.weight: Font.Bold
                    font.letterSpacing: -1.4
                    elide: Text.ElideRight
                }

                Text {
                    id: heroMetaRow
                    visible: Theme.showHeroMeta && Boolean(win.currentItem.id)
                    anchors.left: parent.left
                    anchors.bottom: parent.bottom
                    text: {
                        var p = []
                        if (win.currentItem.source) p.push(String(win.currentItem.source))
                        if (win.currentItem.playtime) p.push(String(win.currentItem.playtime) + " played")
                        if (win.currentItem.running) p.push("● Running")
                        return p.join("   •   ")
                    }
                    color: Theme.fg2
                    font.family: Theme.fontFamily
                    font.pixelSize: Math.round(14 * win.uiScale)
                    font.weight: Font.DemiBold
                }
            }

            // DEAD-CENTERED Carousel Row (first/focused card always sits in the horizontal middle of the screen!)
            Item {
                id: carouselStage
                anchors.left: parent.left
                anchors.right: parent.right
                y: Math.round((parent.height - Math.round(64 * win.uiScale) - height) / 2)
                height: Math.round((Theme.cardHeight * Theme.focusScale + 104) * win.uiScale)
                clip: false

                // Empty state when tab has 0 items
                Column {
                    visible: win.items.length === 0
                    anchors.centerIn: parent
                    spacing: Math.round(10 * win.uiScale)

                    Text {
                        anchors.horizontalCenter: parent.horizontalCenter
                        text: bridge && bridge.libraryLoading ? "Scanning your game library…" : "No items in this tab yet"
                        color: Theme.fg
                        font.family: Theme.fontFamily
                        font.pixelSize: Math.round(22 * win.uiScale)
                        font.weight: Font.Bold
                    }
                    Text {
                        anchors.horizontalCenter: parent.horizontalCenter
                        text: "Use LB / RB to switch tabs, or press Win / Super / Guide to open the Quick Guide."
                        color: Theme.fg2
                        font.family: Theme.fontFamily
                        font.pixelSize: Math.round(14 * win.uiScale)
                    }
                }

                ListView {
                    id: carouselList
                    readonly property int baseCardW: Math.round(Theme.cardHeight * (2 / 3) * win.uiScale)
                    readonly property int centerOffset: Math.max(0, Math.round((width - baseCardW) / 2))

                    visible: win.items.length > 0
                    anchors.fill: parent
                    orientation: ListView.Horizontal
                    spacing: Math.round(Theme.cardGap * win.uiScale)
                    model: win.items
                    currentIndex: win.focusedCardIndex
                    highlightRangeMode: ListView.StrictlyEnforceRange
                    preferredHighlightBegin: centerOffset
                    preferredHighlightEnd: centerOffset + baseCardW
                    snapMode: ListView.SnapToItem
                    highlightMoveDuration: 260
                    boundsBehavior: Flickable.StopAtBounds
                    clip: false

                    // Half-viewport header + footer guarantee card index 0 and last card both sit dead-center!
                    header: Item {
                        width: carouselList.centerOffset
                        height: 1
                    }
                    footer: Item {
                        width: carouselList.centerOffset
                        height: 1
                    }

                    delegate: Item {
                        id: cardSlot
                        required property var modelData
                        required property int index

                        readonly property bool isCardFocused: win.focusZone === "carousel" && index === win.focusedCardIndex
                        readonly property int distFromFocus: index - win.focusedCardIndex
                        readonly property real extraHalf: (Theme.cardHeight * (2 / 3) * (Theme.focusScale - 1.0) * 0.5 + 18) * win.uiScale

                        width: cardDelegate.width
                        height: carouselList.height
                        z: isCardFocused ? 25 : Math.max(1, 12 - Math.abs(distFromFocus))

                        GameCard {
                            id: cardDelegate
                            anchors.verticalCenter: parent.verticalCenter
                            anchors.horizontalCenter: parent.horizontalCenter
                            itemData: cardSlot.modelData
                            focused: cardSlot.isCardFocused
                            distanceFromFocus: cardSlot.distFromFocus
                            uiScale: win.uiScale
                            // Symmetrical push so centered 1.15x+ focused card + cyan/purple halo never touches neighbors
                            xShift: {
                                if (win.focusZone !== "carousel") return 0
                                if (cardSlot.index < win.focusedCardIndex) return -cardSlot.extraHalf
                                if (cardSlot.index > win.focusedCardIndex) return cardSlot.extraHalf
                                return 0
                            }
                            onClicked: {
                                if (win.focusZone === "carousel" && win.focusedCardIndex === cardSlot.index) {
                                    win.openDetailsForCurrent()
                                } else {
                                    win.focusZone = "carousel"
                                    win.focusedCardIndex = cardSlot.index
                                    win.sfx("move")
                                }
                            }
                            onDoubleClicked: {
                                win.focusZone = "carousel"
                                win.focusedCardIndex = cardSlot.index
                                win.sfx("confirm")
                                bridge.launchItem(String(cardSlot.modelData.id || ""))
                            }
                        }
                    }
                }
            }
        }

        // ==================== LAYER 3: #dim (Focus Dim Overlay on TopBar OR Dock) ====================
        Rectangle {
            id: dimOverlay
            anchors.fill: parent
            z: 10
            color: Theme.dimOverlay
            opacity: (win.focusZone === "topbar" || win.focusZone === "dock") ? 1.0 : 0.0
            Behavior on opacity { NumberAnimation { duration: 280; easing.type: Easing.OutCubic } }

            MouseArea {
                anchors.fill: parent
                enabled: win.focusZone === "topbar" || win.focusZone === "dock"
                onClicked: win.focusZone = "carousel"
            }
        }

        // ==================== LAYER 4: #top (TopBar) ====================
        TopBar {
            id: topBar
            anchors.top: parent.top
            anchors.left: parent.left
            anchors.right: parent.right
            z: 20
            tabs: bridge ? bridge.tabs : []
            activeTabIndex: bridge ? bridge.activeTabIndex : 0
            focusActive: win.focusZone === "topbar"
            focusedIndex: win.topBarFocusIndex
            clockText: bridge ? bridge.clockText : ""
            dateText: bridge ? bridge.dateText : ""
            gamepadConnected: bridge ? bridge.gamepadConnected : false
            wifiEnabled: bridge ? bridge.wifiEnabled : false
            bluetoothEnabled: bridge ? bridge.bluetoothEnabled : false
            uiScale: win.uiScale

            onTabActivated: function(idx) {
                win.sfx("move")
                bridge.selectTab(idx)
                win.focusedCardIndex = 0
                win.topBarFocusIndex = idx
                win.focusZone = "carousel"
            }
            onGuideClicked: win.openGuideLocal(!win.guideOpen)
            onSettingsClicked: win.openSettingsModal()
            onPowerClicked: win.openPowerModal()
        }

        // ==================== LAYER 5: #dock (Bottom Floating Pill Dock) ====================
        DockBar {
            id: dockBar
            anchors.bottom: parent.bottom
            anchors.bottomMargin: Math.round(40 * win.uiScale)
            anchors.horizontalCenter: parent.horizontalCenter
            z: 22
            dockItems: bridge ? bridge.dockItems : []
            dockStorefronts: bridge ? bridge.dockStorefronts : []
            focusActive: win.focusZone === "dock"
            focusedIndex: win.dockFocusIndex
            uiScale: win.uiScale

            onLaunchItem: function(itemId) {
                win.sfx("confirm")
                bridge.launchItem(itemId)
                win.focusZone = "carousel"
            }
            onActivateStorefront: function(storeId) {
                win.sfx("move")
                bridge.activateStorefront(storeId)
                win.focusedCardIndex = 0
                win.focusZone = "carousel"
            }
            onRefreshLibraryClicked: {
                win.sfx("confirm")
                bridge.rescanLibrary()
                win.focusZone = "carousel"
            }
            onOpenSettingsClicked: win.openSettingsModal()
        }

        // ==================== LAYER 6: Performance HUD (All 6 Placements, cyan->violet border matching screenshot) ====================
        Rectangle {
            id: perfHudPill
            visible: Boolean(bridge && bridge.fpsHudEnabled && bridge.performancePillText)
            z: 35
            width: Math.round(perfLbl.implicitWidth + 28 * win.uiScale)
            height: Math.round(34 * win.uiScale)
            radius: Math.round(10 * win.uiScale)
            color: Qt.rgba(9/255, 12/255, 18/255, 0.88)
            gradient: Gradient {
                orientation: Gradient.Horizontal
                GradientStop { position: 0.0; color: Theme.withAlpha(Theme.accent, 0.72) }
                GradientStop { position: 1.0; color: Theme.withAlpha(Theme.accent2, 0.78) }
            }

            x: {
                var pos = Theme.perfHudPosition
                var m = Math.round(20 * win.uiScale)
                if (pos.indexOf("left") >= 0) return m
                if (pos.indexOf("center") >= 0) return Math.round((parent.width - width) / 2)
                return parent.width - width - m
            }
            y: {
                var pos = Theme.perfHudPosition
                if (pos.indexOf("bottom") >= 0) return parent.height - height - Math.round(20 * win.uiScale)
                return Math.round(14 * win.uiScale)
            }

            Rectangle {
                anchors.fill: parent
                anchors.margins: 1.5
                radius: Math.max(4, parent.radius - 1.5)
                color: Qt.rgba(10/255, 12/255, 22/255, 0.92)

                Text {
                    id: perfLbl
                    anchors.centerIn: parent
                    text: bridge ? bridge.performancePillText : ""
                    color: Theme.fg
                    font.family: Theme.fontFamily
                    font.pixelSize: Math.round(12 * win.uiScale)
                    font.weight: Font.Bold
                }
            }
        }

        // ==================== LAYER 7: Status Toast ====================
        Rectangle {
            visible: Boolean(bridge && bridge.statusMessage)
            anchors.bottom: dockBar.top
            anchors.bottomMargin: Math.round(16 * win.uiScale)
            anchors.horizontalCenter: parent.horizontalCenter
            z: 45
            width: Math.min(Math.round(parent.width * 0.72), Math.round(toastText.implicitWidth + 32 * win.uiScale))
            height: Math.round(38 * win.uiScale)
            radius: height / 2
            color: Theme.panelSolid
            border.width: 1
            border.color: Theme.accent

            Text {
                id: toastText
                anchors.centerIn: parent
                width: parent.width - Math.round(24 * win.uiScale)
                horizontalAlignment: Text.AlignHCenter
                text: bridge ? bridge.statusMessage : ""
                color: Theme.fg
                font.family: Theme.fontFamily
                font.pixelSize: Math.round(13 * win.uiScale)
                font.weight: Font.DemiBold
                elide: Text.ElideRight
            }
        }

        // ==================== LAYER 8: Subtle Bottom-Right Shell Indicator ====================
        Rectangle {
            id: shellModeBadge
            anchors.right: parent.right
            anchors.bottom: parent.bottom
            anchors.rightMargin: Math.round(18 * win.uiScale)
            anchors.bottomMargin: Math.round(14 * win.uiScale)
            z: 30
            width: Math.round(shellModeText.implicitWidth + 20 * win.uiScale)
            height: Math.round(26 * win.uiScale)
            radius: height / 2
            color: Theme.isLight ? Qt.rgba(1, 1, 1, 0.72) : Qt.rgba(14/255, 21/255, 40/255, 0.72)
            border.width: 1
            border.color: Theme.withAlpha(Theme.accent, 0.34)

            Text {
                id: shellModeText
                anchors.centerIn: parent
                text: "Native Shell"
                color: Theme.accent
                font.family: Theme.fontFamily
                font.pixelSize: Math.round(11 * win.uiScale)
                font.weight: Font.DemiBold
            }
        }

        // ==================== LAYER 9: Floating Quick Guide Bar Window ====================
        Window {
            id: guideHostWin
            title: "BuildSlateOS Quick Guide"
            transientParent: null
            color: "transparent"
            flags: Qt.FramelessWindowHint | Qt.WindowStaysOnTopHint
            width: win.width
            height: win.height
            x: win.x
            y: win.y
            visible: win.guideOpen

            FocusScope {
                id: guideKeyRoot
                anchors.fill: parent
                focus: true

                Keys.onPressed: function(event) {
                    if (event.key === Qt.Key_Left) { win.handleAction("left"); event.accepted = true }
                    else if (event.key === Qt.Key_Right) { win.handleAction("right"); event.accepted = true }
                    else if (event.key === Qt.Key_Up) { win.handleAction("up"); event.accepted = true }
                    else if (event.key === Qt.Key_Down) { win.handleAction("down"); event.accepted = true }
                    else if (event.key === Qt.Key_Return || event.key === Qt.Key_Enter || event.key === Qt.Key_Space) {
                        win.handleAction("confirm"); event.accepted = true
                    } else if (event.key === Qt.Key_Escape || event.key === Qt.Key_Backspace) {
                        win.handleAction("back"); event.accepted = true
                    } else if (event.key === Qt.Key_Q || event.key === Qt.Key_PageUp) {
                        win.handleAction("lb"); event.accepted = true
                    } else if (event.key === Qt.Key_E || event.key === Qt.Key_PageDown) {
                        win.handleAction("rb"); event.accepted = true
                    } else if (event.key === Qt.Key_G || event.key === Qt.Key_Tab || event.key === Qt.Key_F1) {
                        win.openGuideLocal(false); event.accepted = true
                    }
                }

                GuideBar {
                    id: guideBar
                    open: win.guideOpen
                    side: bridge ? bridge.guideSide : "right"
                    drawerWidth: bridge ? bridge.guideWidth : 380
                    uiScale: win.uiScale
                    appRunning: bridge ? bridge.appRunning : false
                    runningTitle: bridge ? bridge.runningTitle : ""
                    runningTasks: bridge ? bridge.runningTasks : []
                    alertsList: bridge ? bridge.alerts : []
                    perfMetrics: bridge ? bridge.perfMetrics : ({})
                    appAudioStreams: bridge ? bridge.appAudioStreams : []
                    volume: bridge ? bridge.volume : 100
                    musicVolume: bridge ? bridge.musicVolume : 35
                    sfxVolume: bridge ? bridge.sfxVolume : 55
                    muted: bridge ? bridge.muted : false
                    micMuted: bridge ? bridge.micMuted : false
                    wifiAvailable: bridge ? bridge.wifiAvailable : true
                    wifiEnabled: bridge ? bridge.wifiEnabled : false
                    bluetoothAvailable: bridge ? bridge.bluetoothAvailable : true
                    bluetoothEnabled: bridge ? bridge.bluetoothEnabled : false
                    surfsharkAvailable: bridge ? bridge.surfsharkAvailable : false
                    surfsharkEnabled: bridge ? bridge.surfsharkEnabled : false
                    touchpadEnabled: bridge ? bridge.touchpadEnabled : true
                    brightnessPct: bridge ? bridge.brightnessPct : 85
                    gameModeEnabled: bridge ? bridge.gameModeEnabled : false
                    nightLightEnabled: bridge ? bridge.nightLightEnabled : false
                    stayAwakeEnabled: bridge ? bridge.stayAwakeEnabled : false
                    airplaneEnabled: bridge ? bridge.airplaneEnabled : false
                    dndEnabled: bridge ? bridge.dndEnabled : false
                    musicEnabled: bridge ? bridge.musicEnabled : true
                    fpsHudEnabled: bridge ? bridge.fpsHudEnabled : false
                    mangohudEnabled: bridge ? bridge.mangohudEnabled : false
                    perfHudPosition: bridge ? bridge.perfHudPosition : Theme.perfHudPosition
                    perfHudLevelName: bridge ? bridge.perfHudLevelName : "compact"
                    backPaddleMode: bridge ? bridge.backPaddleMode : "hold"
                    quickGridCols: bridge ? bridge.quickGridCols : 4
                    quickHiddenTiles: bridge ? bridge.quickHiddenTiles : []
                    themeName: Theme.themeName
                    updateButtonLabel: bridge ? bridge.updateButtonLabel : "Check for Updates"
                    updateAvailable: bridge ? bridge.updateAvailable : false
                    updateBusy: bridge ? bridge.updateBusy : false
                    updateProgressPct: bridge ? bridge.updateProgressPct : 0
                    updateStatusText: bridge ? bridge.updateStatusText : ""
                    forceNativeOnBoot: bridge ? bridge.forceNative : false
                    versionText: bridge ? bridge.version : "0.9.25"

                    onCloseRequested: win.openGuideLocal(false)
                    onOpenPowerRequested: {
                        win.openGuideLocal(false)
                        win.raiseHomeWindow()
                        win.openPowerModal()
                    }
                    onOpenSettingsRequested: {
                        win.openGuideLocal(false)
                        win.raiseHomeWindow()
                        win.openSettingsModal()
                    }
                    onOpenDiagnosticsRequested: {
                        win.openGuideLocal(false)
                        win.raiseHomeWindow()
                        bridge.refreshChecks()
                        win.diagnosticsOpen = true
                    }
                    onReturnHomeRequested: {
                        win.openGuideLocal(false)
                        win.raiseHomeWindow()
                        win.focusZone = "carousel"
                    }
                    onToggleMuteRequested: bridge.toggleMute()
                    onSetVolumeRequested: function(v) { bridge.setVolume(v) }
                    onStepVolumeRequested: function(d) { bridge.stepVolume(d) }
                    onSetMusicVolumeRequested: function(v) { bridge.setMusicVolume(v) }
                    onSetSfxVolumeRequested: function(v) { bridge.setSfxVolume(v) }
                    onSetDrawerWidthRequested: function(px) { bridge.setGuideWidthLive(px) }
                    onQuickActionRequested: function(act, payload) { bridge.runQuickAction(act, payload) }
                    onToggleWifiRequested: bridge.toggleWifi()
                    onToggleBluetoothRequested: bridge.toggleBluetooth()
                    onToggleGameModeRequested: bridge.toggleGameMode()
                    onToggleFpsHudRequested: bridge.toggleFpsHud()
                    onSetMangohudRequested: function(en) { bridge.setMangohudEnabled(en) }
                    onSetPerfHudPositionRequested: function(pos) { bridge.setPerfHudPosition(pos) }
                    onSetPerfHudLevelRequested: function(lvl) { bridge.setPerfHudLevel(lvl) }
                    onSetBackPaddleModeRequested: function(m) { bridge.setBackPaddleMode(m) }
                    onSetQuickGridColsRequested: function(c) { bridge.setQuickGridCols(c) }
                    onToggleQuickTileHiddenRequested: function(tid) { bridge.toggleQuickTileHidden(tid) }
                    onToggleMusicRequested: bridge.toggleMusicEnabled()
                    onCycleHudPosRequested: bridge.cyclePerfHudPosition()
                    onCycleThemeRequested: bridge.cycleTheme()
                    onRescanLibraryRequested: bridge.rescanLibrary()
                    onCheckOrInstallUpdateRequested: bridge.checkOrInstallUpdate()
                    onRecheckUpdatesRequested: bridge.recheckUpdates()
                    onSwitchLegacyRequested: bridge.switchToLegacy()
                    onToggleForceNativeRequested: bridge.setForceNative(!bridge.forceNative)
                    onRefreshAppAudioRequested: bridge.refreshAppAudio()
                    onSetAppAudioVolumeRequested: function(sid, vol) { bridge.setAppAudioVolume(sid, vol) }
                    onToggleAppAudioMuteRequested: function(sid, mut) { bridge.toggleAppAudioMute(sid, mut) }
                    onFocusTaskRequested: function(iid, title, pid) {
                        bridge.focusTask(iid, title, pid)
                        win.openGuideLocal(false)
                    }
                    onTerminateTaskRequested: function(iid, title, pid) {
                        bridge.terminateTask(iid, title, pid)
                    }
                    onClearAlertsRequested: bridge.clearAlerts()
                    onTestAlertRequested: bridge.pushTestAlert()
                    onSfxMove: win.sfx("move")
                    onSfxConfirm: win.sfx("confirm")
                }
            }
        }

        // ==================== LAYER 9.5: CouchCast-style Floating Volume Bar OSD Window ====================
        Window {
            id: volumeOsdWin
            title: "BuildSlateOS Volume"
            transientParent: null
            color: "transparent"
            flags: Qt.FramelessWindowHint | Qt.WindowStaysOnTopHint | Qt.WindowDoesNotAcceptFocus | Qt.WindowTransparentForInput
            width: Math.round(326 * win.uiScale)
            height: Math.round(78 * win.uiScale)
            x: Math.round((Screen.width - width) * 0.5)
            y: Math.round(Screen.height - height - 118 * win.uiScale)
            visible: volumeOsd.shown || volumeOsd.opacity > 0.01

            Item {
                id: volumeOsd
                anchors.centerIn: parent
                property bool shown: false
                property string labelText: "Master Volume"
                property int volumePct: 75
                property bool isMutedState: false

                function showVolume(label, pct, mutedFlag) {
                    labelText = String(label || "Master Volume")
                    volumePct = Math.max(0, Math.min(100, Math.round(Number(pct))))
                    isMutedState = Boolean(mutedFlag) || volumePct <= 0
                    shown = true
                    if (!volumeOsdWin.visible) volumeOsdWin.show()
                    osdHideTimer.restart()
                }

                Timer {
                    id: osdHideTimer
                    interval: 1650
                    repeat: false
                    onTriggered: volumeOsd.shown = false
                }

                width: Math.round(310 * win.uiScale)
                height: Math.round(62 * win.uiScale)
                opacity: volumeOsd.shown ? 1.0 : 0.0

                Behavior on opacity { NumberAnimation { duration: 100; easing.type: Easing.OutCubic } }

                // Soft drop shadow
                Rectangle {
                    anchors.fill: parent
                    anchors.topMargin: Math.round(5 * win.uiScale)
                    anchors.bottomMargin: -Math.round(7 * win.uiScale)
                    anchors.leftMargin: -Math.round(4 * win.uiScale)
                    anchors.rightMargin: -Math.round(4 * win.uiScale)
                    radius: Math.round(18 * win.uiScale)
                    color: Qt.rgba(0, 0, 0, 0.45)
                }

                // Glass body with 2-tone cyan->violet border (red when muted)
                Rectangle {
                    anchors.fill: parent
                    radius: Math.round(16 * win.uiScale)
                    color: Theme.withAlpha(Theme.panelSolid, 0.94)
                    border.width: 1.5
                    border.color: volumeOsd.isMutedState
                        ? "#f87171"
                        : Theme.mixColor(Theme.accent2, Theme.accent, 0.55, 1.0)

                    RowLayout {
                        anchors.fill: parent
                        anchors.leftMargin: Math.round(14 * win.uiScale)
                        anchors.rightMargin: Math.round(16 * win.uiScale)
                        spacing: Math.round(12 * win.uiScale)

                        Rectangle {
                            Layout.preferredWidth: Math.round(34 * win.uiScale)
                            Layout.preferredHeight: width
                            radius: Math.round(10 * win.uiScale)
                            color: volumeOsd.isMutedState
                                ? Qt.rgba(239/255, 68/255, 68/255, 0.22)
                                : Theme.withAlpha(Theme.accent, 0.16)
                            border.width: 1
                            border.color: volumeOsd.isMutedState
                                ? Qt.rgba(248/255, 113/255, 113/255, 0.55)
                                : Theme.withAlpha(Theme.accent, 0.45)

                            VectorIcon {
                                anchors.centerIn: parent
                                width: Math.round(18 * win.uiScale)
                                height: width
                                iconName: volumeOsd.isMutedState ? "volume_mute" : "volume"
                                color: volumeOsd.isMutedState ? "#fecaca" : Theme.accent
                            }
                        }

                        ColumnLayout {
                            Layout.fillWidth: true
                            spacing: Math.round(6 * win.uiScale)

                            RowLayout {
                                Layout.fillWidth: true
                                Text {
                                    Layout.fillWidth: true
                                    text: volumeOsd.labelText
                                    color: Theme.fg
                                    font.family: Theme.fontFamily
                                    font.pixelSize: Math.round(12.5 * win.uiScale)
                                    font.weight: Font.Bold
                                    elide: Text.ElideRight
                                }
                                Text {
                                    text: volumeOsd.isMutedState ? "Muted" : (volumeOsd.volumePct + "%")
                                    color: volumeOsd.isMutedState ? "#fca5a5" : Theme.accent
                                    font.family: Theme.fontFamily
                                    font.pixelSize: Math.round(12.5 * win.uiScale)
                                    font.weight: Font.Bold
                                }
                            }

                            Rectangle {
                                Layout.fillWidth: true
                                Layout.preferredHeight: Math.round(7 * win.uiScale)
                                radius: height / 2
                                color: Qt.rgba(1, 1, 1, 0.14)
                                clip: true

                                Rectangle {
                                    height: parent.height
                                    width: parent.width * (volumeOsd.isMutedState ? 0.0 : (volumeOsd.volumePct / 100.0))
                                    radius: height / 2
                                    gradient: Gradient {
                                        orientation: Gradient.Horizontal
                                        GradientStop { position: 0.0; color: volumeOsd.isMutedState ? "#ef4444" : Theme.accent }
                                        GradientStop { position: 1.0; color: volumeOsd.isMutedState ? "#f87171" : Theme.accent2 }
                                    }
                                    Behavior on width { NumberAnimation { duration: 90; easing.type: Easing.OutCubic } }
                                }
                            }
                        }
                    }
                }
            }
        }

        // ==================== LAYER 10: Native Modals (Game Details, Settings, Power, Diagnostics) ====================
        GameDetailsModal {
            id: detailsModal
            open: win.detailsModalOpen
            itemData: win.detailsItem
            extraInfo: bridge ? bridge.detailsInfo : ({})
            allTabs: bridge ? bridge.tabs : []
            musicEnabled: bridge ? bridge.musicEnabled : true
            sgdbSearchResults: bridge ? bridge.sgdbSearchResults : []
            sgdbAssets: bridge ? bridge.sgdbAssets : []
            sgdbStatus: bridge ? bridge.sgdbStatus : ""
            themeCandidates: bridge ? bridge.themeCandidates : []
            protonTools: bridge ? bridge.protonTools : []
            protonAssigned: bridge ? bridge.protonAssigned : ({})
            uiScale: win.uiScale
            onCloseRequested: { win.sfx("back"); win.detailsModalOpen = false; keyRoot.forceActiveFocus() }
            onPlayRequested: function(iid) {
                win.detailsModalOpen = false
                bridge.launchItem(iid)
            }
            onRefreshMetaRequested: function(iid) {
                bridge.fetchGameDetails(iid)
                bridge.rescanLibrary()
            }
            onOptionsOpenedRequested: function(iid) {
                bridge.loadProtonTools()
            }
            onStopRunningRequested: function(iid, title) {
                bridge.terminateTask(iid, title, 0)
            }
            onToggleMusicRequested: bridge.toggleMusicEnabled()
            onToggleFavoriteRequested: function(iid) {
                bridge.toggleFavorite(iid)
            }
            onTogglePinRequested: function(iid) {
                bridge.togglePinToDock(iid)
            }
            onUninstallRequested: function(iid, delSaves) {
                win.detailsModalOpen = false
                bridge.uninstallItemWithOptions(iid, delSaves)
            }
            onSaveMetaRequested: function(iid, title, desc, itemType, inputBridge) {
                bridge.saveItemMeta(iid, title, desc, itemType, inputBridge)
            }
            onToggleTabRequested: function(iid, tid) {
                bridge.toggleItemTab(iid, tid)
            }
            onResetArtworkRequested: function(iid, kind) {
                bridge.resetItemArtwork(iid, kind)
            }
            onRefetchArtworkRequested: function(iid) {
                bridge.refetchItemArtwork(iid)
            }
            onSearchSgdbRequested: function(q) {
                bridge.searchSgdb(q)
            }
            onLoadSgdbAssetsRequested: function(gid, kind) {
                bridge.loadSgdbAssets(gid, kind)
            }
            onApplySgdbAssetRequested: function(iid, kind, url) {
                bridge.applySgdbAsset(iid, kind, url)
            }
            onSearchThemeRequested: function(iid, q) {
                bridge.searchThemeMusic(iid, q)
            }
            onSelectThemeRequested: function(iid, url, title, source, mode) {
                bridge.selectThemeMusic(iid, url, title, source, mode)
            }
            onSetThemeTrimRequested: function(iid, sec) {
                bridge.setThemeTrim(iid, sec)
            }
            onSetProtonRequested: function(iid, tool, appid) {
                bridge.setItemProton(iid, tool, appid)
            }
            onSfxMove: win.sfx("move")
            onSfxConfirm: win.sfx("confirm")
        }

        SettingsModal {
            id: settingsModal
            open: win.settingsModalOpen
            versionText: bridge ? bridge.version : "0.9.25"
            previousVersion: bridge ? bridge.previousVersion : ""
            updateRepo: bridge ? bridge.updateRepo : "LocalEClown/BuildSlateOS-rebuild"
            updateButtonLabel: bridge ? bridge.updateButtonLabel : "Check Updates"
            forceNative: bridge ? bridge.forceNative : false
            fpsHudEnabled: bridge ? bridge.fpsHudEnabled : false
            backendConnected: bridge ? bridge.backendConnected : false
            backupCount: bridge ? bridge.backupCount : 0
            runningTasks: bridge ? bridge.runningTasks : []
            audioConfig: bridge ? bridge.audioConfig : ({})
            uiTokens: bridge ? bridge.uiTokens : ({})
            systemVolume: bridge ? bridge.volume : 75
            guideSide: bridge ? bridge.guideSide : "right"
            guideWidth: bridge ? bridge.guideWidth : 380
            uiScale: win.uiScale
            onCloseRequested: { win.sfx("back"); win.settingsModalOpen = false }
            onOpenDiagnosticsRequested: {
                win.settingsModalOpen = false
                bridge.refreshChecks()
                win.diagnosticsOpen = true
            }
            onLaunchTestOverlayRequested: bridge.launchTestOverlay()
            onSwitchToLegacyRequested: bridge.switchToLegacy()
            onCheckOrInstallUpdateRequested: bridge.checkOrInstallUpdate()
            onRollbackRequested: bridge.rollbackToPrevious()
            onSetForceNativeRequested: function(en) { bridge.setForceNative(en) }
            onRescanLibraryRequested: bridge.rescanLibrary()
            onReplaySplashRequested: {
                win.settingsModalOpen = false
                win.splashActive = true
            }
            onSaveBackupRequested: bridge.saveSettingsBackup()
            onRestoreBackupRequested: bridge.restoreLatestBackup()
            onToggleFpsHudRequested: bridge.toggleFpsHud()
            onCycleHudPosRequested: bridge.cyclePerfHudPosition()
            onSetSystemVolumeRequested: function(v) { bridge.setVolume(v) }
            onPreviewSfxRequested: function(p) { bridge.previewSfxPreset(p) }
            onPreviewSplashSoundRequested: function(p) { bridge.playSplashSound(p) }
            onFocusTaskRequested: function(iid, title, pid) { bridge.focusTask(iid, title, pid) }
            onTerminateTaskRequested: function(iid, title, pid) { bridge.terminateTask(iid, title, pid) }
            onDesktopToolRequested: function(tid) { bridge.openDesktopTool(tid) }
            onUpdateSettingRequested: function(k, v) { bridge.updateUiSetting(k, v) }
            onSfxMove: win.sfx("move")
            onSfxConfirm: win.sfx("confirm")
        }

        PowerModal {
            id: powerModal
            open: win.powerModalOpen
            uiScale: win.uiScale
            onCloseRequested: { win.sfx("back"); win.powerModalOpen = false }
            onActionConfirmed: function(act) {
                win.powerModalOpen = false
                bridge.powerAction(act)
            }
        }

        // Optional System Diagnostics Sheet
        Rectangle {
            visible: win.diagnosticsOpen
            anchors.fill: parent
            z: 98
            color: Qt.rgba(0, 0, 0, 0.72)

            MouseArea { anchors.fill: parent }

            SelfCheckView {
                anchors.fill: parent
                anchors.margins: Math.round(36 * win.uiScale)
                checks: bridge ? bridge.checks : []
                summary: bridge ? bridge.summary : ({})
                onCloseRequested: win.diagnosticsOpen = false
                onRefreshRequested: bridge.refreshChecks()
                onTestOverlayRequested: bridge.launchTestOverlay()
            }
        }

        // ==================== LAYER 10.5: Cinematic Launch Loading Overlay ====================
        LaunchOverlay {
            id: launchOverlay
            open: Boolean(bridge && bridge.launchOverlayOpen)
            itemData: bridge ? bridge.launchOverlayItem : ({})
            statusText: bridge ? bridge.launchOverlayStatus : "Launching…"
            uiScale: win.uiScale
            onReturnRequested: bridge.dismissLaunchOverlay()
            onForceStopRequested: bridge.forceStopLaunched()
        }

        // ==================== LAYER 11: Animated Startup Splash Screen ====================
        SplashOverlay {
            id: splashOverlay
            active: win.splashActive
            libraryReady: Boolean(bridge && !bridge.libraryLoading)
            splashStyle: bridge ? bridge.splashStyle : "bloom"
            versionText: bridge ? bridge.version : "0.9.25"
            uiScale: win.uiScale
            onSoundRequested: {
                if (bridge) bridge.playSplashSound("")
            }
            onFinished: {
                win.splashActive = false
            }
        }
    }
}
