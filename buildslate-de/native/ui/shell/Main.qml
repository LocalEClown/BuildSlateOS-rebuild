import QtQuick
import QtQuick.Layouts
import QtQuick.Window
import "../tokens"

// BuildSlateOS Native v0.8.3 Hello-World & Self-Check Window.
// Preserves exact v0.7.41 colors, typography, spacing, and focus glow.
// Uses an explicit controller focus map (never geometry guessing).
Window {
    id: win
    visible: true
    width: 1280
    height: 720
    visibility: Window.FullScreen
    title: "BuildSlateOS Native — v" + bridge.version
    color: Theme.base

    // Focus zone: "topbar" | "overview" (cards) | "actions" (Update / Switch Back) | "selfcheck"
    property string activeTab: "overview"
    property int topbarIndex: 0       // 0 = Overview, 1 = Self-Check
    property int overviewCardIndex: 0 // 0..2 cards
    property int actionBtnIndex: 0    // 0 = Check for Updates, 1 = Switch Back to Old Version
    property string focusZone: "overview"

    // Subtle obsidian background gradient matching v0.7.41 projector mood
    Rectangle {
        anchors.fill: parent
        gradient: Gradient {
            GradientStop { position: 0.0; color: Theme.base }
            GradientStop { position: 1.0; color: Theme.panelSolid }
        }
    }

    // Root keyboard / controller focus target (explicit focus maps)
    Item {
        id: focusRoot
        anchors.fill: parent
        focus: true

        Keys.onLeftPressed: {
            if (win.focusZone === "topbar") {
                if (win.topbarIndex > 0) win.topbarIndex -= 1
                win.activeTab = win.topbarIndex === 0 ? "overview" : "selfcheck"
            } else if (win.focusZone === "overview") {
                if (win.overviewCardIndex > 0) win.overviewCardIndex -= 1
            } else if (win.focusZone === "actions") {
                if (win.actionBtnIndex > 0) win.actionBtnIndex -= 1
            } else if (win.focusZone === "selfcheck") {
                selfCheckView.handleLeft()
            }
        }
        Keys.onRightPressed: {
            if (win.focusZone === "topbar") {
                if (win.topbarIndex < 1) win.topbarIndex += 1
                win.activeTab = win.topbarIndex === 0 ? "overview" : "selfcheck"
            } else if (win.focusZone === "overview") {
                if (win.overviewCardIndex < 2) win.overviewCardIndex += 1
            } else if (win.focusZone === "actions") {
                if (win.actionBtnIndex < 1) win.actionBtnIndex += 1
            } else if (win.focusZone === "selfcheck") {
                selfCheckView.handleRight()
            }
        }
        Keys.onUpPressed: {
            if (win.focusZone === "overview") {
                win.focusZone = "topbar"
            } else if (win.focusZone === "actions") {
                win.focusZone = "overview"
            } else if (win.focusZone === "selfcheck") {
                selfCheckView.handleUp()
            }
        }
        Keys.onDownPressed: {
            if (win.focusZone === "topbar") {
                win.focusZone = win.activeTab
            } else if (win.focusZone === "overview") {
                win.focusZone = "actions"
            } else if (win.focusZone === "selfcheck") {
                selfCheckView.handleDown()
            }
        }
        Keys.onReturnPressed: confirmAction()
        Keys.onEnterPressed: confirmAction()
        Keys.onSpacePressed: confirmAction()
        Keys.onEscapePressed: {
            if (win.focusZone !== "topbar") {
                win.focusZone = "topbar"
            } else {
                Qt.quit()
            }
        }

        function confirmAction() {
            if (win.focusZone === "topbar") {
                win.activeTab = win.topbarIndex === 0 ? "overview" : "selfcheck"
                win.focusZone = win.activeTab
                return
            }
            if (win.focusZone === "overview") {
                if (win.overviewCardIndex === 0) {
                    win.topbarIndex = 1
                    win.activeTab = "selfcheck"
                    win.focusZone = "selfcheck"
                } else if (win.overviewCardIndex === 1) {
                    bridge.launchTestOverlay()
                } else {
                    themeToggle()
                }
                return
            }
            if (win.focusZone === "actions") {
                if (win.actionBtnIndex === 0) {
                    bridge.checkOrInstallUpdate()
                } else {
                    bridge.switchToLegacy()
                }
                return
            }
            if (win.focusZone === "selfcheck") {
                selfCheckView.handleConfirm()
            }
        }

        function themeToggle() {
            const order = ["dark", "midnight", "black", "light"]
            const next = (order.indexOf(Theme.themeName) + 1) % order.length
            Theme.themeName = order[next]
        }

        // Main content frame preserving v0.7.41 margins
        ColumnLayout {
            anchors.fill: parent
            anchors.topMargin: Math.min(Theme.marginTop, 60)
            anchors.leftMargin: Theme.marginLeft
            anchors.rightMargin: Theme.marginLeft
            anchors.bottomMargin: 40
            spacing: Theme.rowSpacing

            // Top bar matching v0.7.41 tabs
            RowLayout {
                Layout.fillWidth: true
                spacing: 16

                Text {
                    text: "BuildSlateOS"
                    color: Theme.accent
                    font.family: Theme.fontMain
                    font.pixelSize: Theme.hudClockFontSize
                    font.weight: Theme.fontWeight
                }

                Text {
                    text: "v" + bridge.version + "  •  Native Qt6/QML"
                    color: Theme.fg2
                    font.family: Theme.fontMain
                    font.pixelSize: Theme.hudTopbarFontSize
                    font.weight: Theme.fontWeight
                }

                Item { Layout.fillWidth: true }

                Repeater {
                    model: [
                        { id: "overview", label: "Overview" },
                        { id: "selfcheck", label: "Self-Check" }
                    ]
                    delegate: Rectangle {
                        required property var modelData
                        required property int index
                        readonly property bool isSelected: win.activeTab === modelData.id
                        readonly property bool isFocused: win.focusZone === "topbar" && win.topbarIndex === index
                        implicitWidth: 140
                        implicitHeight: 40
                        radius: 10
                        color: isSelected ? Theme.glass : "transparent"
                        border.width: isFocused ? Theme.focusBorderWidth : (isSelected ? 1 : 0)
                        border.color: isFocused ? Theme.focusBorderColor : Theme.glassBorder

                        Text {
                            anchors.centerIn: parent
                            text: modelData.label
                            color: isSelected ? Theme.fg : Theme.fg2
                            font.family: Theme.fontMain
                            font.pixelSize: Theme.hudTopbarFontSize
                            font.weight: Theme.fontWeight
                        }
                        MouseArea {
                            anchors.fill: parent
                            onClicked: {
                                win.topbarIndex = index
                                win.activeTab = modelData.id
                                win.focusZone = modelData.id
                            }
                        }
                    }
                }
            }

            // Overview screen (Hello-World mirroring v0.7.41 hero + single card row + couch action buttons)
            ColumnLayout {
                visible: win.activeTab === "overview"
                Layout.fillWidth: true
                Layout.fillHeight: true
                spacing: 24

                ColumnLayout {
                    spacing: 10
                    Text {
                        text: "Native Desktop Skeleton"
                        color: Theme.fg
                        font.family: Theme.fontMain
                        font.pixelSize: Theme.hudHeroInfoFontSize
                        font.weight: Theme.fontWeight
                    }
                    Text {
                        text: "Same v0.7.41 look & feel. Qt6/QML shell, D-Bus services, and LayerShellQt overlays. Use the buttons below anytime to check for updates or jump back to your games."
                        color: Theme.fg2
                        font.family: Theme.fontMain
                        font.pixelSize: 18
                        font.weight: Font.Normal
                        wrapMode: Text.WordWrap
                        Layout.maximumWidth: 860
                    }
                }

                Item { Layout.fillHeight: true }

                // Single horizontal card row (matches v0.7.41 card geometry & focus glow)
                RowLayout {
                    spacing: Theme.cardGap

                    Repeater {
                        model: [
                            { title: "Self-Check", sub: "Probe KWin, LayerShellQt, input & KDE helpers", tag: "N0-B" },
                            { title: "Test Overlay", sub: "Verify click-through LayerShellQt above games", tag: "Wayland" },
                            { title: "Theme Preview", sub: "Cycle Dark, Midnight, Black & Light tokens", tag: Theme.themeName }
                        ]
                        delegate: Rectangle {
                            required property var modelData
                            required property int index
                            readonly property bool isFocused: win.focusZone === "overview" && win.overviewCardIndex === index

                            implicitWidth: 210
                            implicitHeight: Theme.cardHeight
                            radius: Theme.cardRadius
                            color: Theme.panel
                            opacity: isFocused ? 1.0 : Theme.unfocusedDim
                            scale: isFocused ? Theme.focusScale : 1.0
                            border.width: isFocused ? Theme.focusBorderWidth : 1
                            border.color: isFocused ? Theme.focusBorderColor : Theme.glassBorder
                            z: isFocused ? 10 : 1

                            Behavior on scale { NumberAnimation { duration: 150; easing.type: Easing.OutCubic } }
                            Behavior on opacity { NumberAnimation { duration: 150 } }

                            ColumnLayout {
                                anchors.fill: parent
                                anchors.margins: 20
                                spacing: 10

                                Text {
                                    text: modelData.tag.toUpperCase()
                                    color: Theme.accent
                                    font.family: Theme.fontMain
                                    font.pixelSize: 12
                                    font.weight: Theme.fontWeight
                                }

                                Item { Layout.fillHeight: true }

                                Text {
                                    text: modelData.title
                                    color: Theme.fg
                                    font.family: Theme.fontMain
                                    font.pixelSize: 22
                                    font.weight: Theme.fontWeight
                                }
                                Text {
                                    text: modelData.sub
                                    color: Theme.fg2
                                    font.family: Theme.fontMain
                                    font.pixelSize: 13
                                    font.weight: Font.Normal
                                    wrapMode: Text.WordWrap
                                    Layout.fillWidth: true
                                }
                            }

                            MouseArea {
                                anchors.fill: parent
                                onClicked: {
                                    win.focusZone = "overview"
                                    win.overviewCardIndex = index
                                    focusRoot.confirmAction()
                                }
                            }
                        }
                    }
                }

                // Couch action row: Check for Updates + Switch Back to Old Version (v0.7.41)
                RowLayout {
                    spacing: 16

                    // Action 0: Check for Updates / Install Update
                    Rectangle {
                        readonly property bool isFocused: win.focusZone === "actions" && win.actionBtnIndex === 0
                        implicitWidth: 250
                        implicitHeight: 52
                        radius: Theme.cardRadius
                        color: isFocused ? Theme.panelSolid : Theme.glass
                        border.width: isFocused ? Theme.focusBorderWidth : 1
                        border.color: isFocused
                                      ? Theme.focusBorderColor
                                      : (bridge.updateAvailable ? Theme.accent : Theme.glassBorder)
                        scale: isFocused ? 1.04 : 1.0
                        opacity: bridge.updateBusy ? 0.72 : 1.0
                        Behavior on scale { NumberAnimation { duration: 140; easing.type: Easing.OutCubic } }

                        Text {
                            anchors.centerIn: parent
                            text: bridge.updateButtonLabel
                            color: bridge.updateAvailable ? Theme.accent : Theme.fg
                            font.family: Theme.fontMain
                            font.pixelSize: Theme.hudTopbarFontSize
                            font.weight: Theme.fontWeight
                        }
                        MouseArea {
                            anchors.fill: parent
                            onClicked: {
                                win.focusZone = "actions"
                                win.actionBtnIndex = 0
                                bridge.checkOrInstallUpdate()
                            }
                        }
                    }

                    // Action 1: Switch Back to Old Version (v0.7.41)
                    Rectangle {
                        readonly property bool isFocused: win.focusZone === "actions" && win.actionBtnIndex === 1
                        implicitWidth: 330
                        implicitHeight: 52
                        radius: Theme.cardRadius
                        color: isFocused ? Theme.panelSolid : Theme.glass
                        border.width: isFocused ? Theme.focusBorderWidth : 1
                        border.color: isFocused ? Theme.focusBorderColor : Theme.glassBorder
                        scale: isFocused ? 1.04 : 1.0
                        Behavior on scale { NumberAnimation { duration: 140; easing.type: Easing.OutCubic } }

                        Text {
                            anchors.centerIn: parent
                            text: "Switch Back to Old Version (v" + bridge.legacyVersion + ")"
                            color: Theme.fg
                            font.family: Theme.fontMain
                            font.pixelSize: Theme.hudTopbarFontSize
                            font.weight: Theme.fontWeight
                        }
                        MouseArea {
                            anchors.fill: parent
                            onClicked: {
                                win.focusZone = "actions"
                                win.actionBtnIndex = 1
                                bridge.switchToLegacy()
                            }
                        }
                    }
                }

                Text {
                    visible: bridge.statusMessage.length > 0
                    text: bridge.statusMessage
                    color: Theme.accent
                    font.family: Theme.fontMain
                    font.pixelSize: 15
                    font.weight: Theme.fontWeight
                    Layout.fillWidth: true
                    wrapMode: Text.WordWrap
                }
            }

            // Read-only Self-Check screen
            SelfCheckView {
                id: selfCheckView
                visible: win.activeTab === "selfcheck"
                Layout.fillWidth: true
                Layout.fillHeight: true
                active: win.focusZone === "selfcheck"
                checks: bridge.checks
                summary: bridge.summary
                statusMessage: bridge.statusMessage
                onRefreshRequested: bridge.refreshChecks()
                onTestOverlayRequested: bridge.launchTestOverlay()
                onFocusTopBarRequested: win.focusZone = "topbar"
            }
        }
    }
}
