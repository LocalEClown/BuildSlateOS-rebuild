import QtQuick
import QtQuick.Layouts
import "../tokens"

// Top Bar matching screenshot v0.5.8__2__: auto-reveals when focused/hovered,
// clean rounded tab pills (no LB/RB boxes), crisp clock + date, controller & audio icons,
// Settings gear button, and Power button.
Item {
    id: root
    implicitHeight: 74

    property var tabs: []
    property int activeTabIndex: 0
    property int focusTabIndex: 0
    property bool focusActive: false
    property bool revealed: false
    property string clockText: ""
    property string dateText: ""
    property bool gamepadConnected: false
    property bool muted: false
    property bool guideOpen: false

    // Focus slots: 0..tabs.length-1 = tab chips, tabs.length = Settings gear, tabs.length+1 = Power
    readonly property int maxFocusIndex: tabs.length + 1

    signal tabSelected(int idx)
    signal audioClicked()
    signal settingsRequested()
    signal powerRequested()

    opacity: (revealed || focusActive || hoverArea.containsMouse) ? 1.0 : 0.0
    y: (revealed || focusActive || hoverArea.containsMouse) ? 0 : -14
    Behavior on opacity { NumberAnimation { duration: 200; easing.type: Easing.OutCubic } }
    Behavior on y { NumberAnimation { duration: 220; easing.type: Easing.OutCubic } }

    // Invisible top-edge mouse hover target so moving mouse to top reveals the bar
    MouseArea {
        id: hoverArea
        anchors.fill: parent
        hoverEnabled: true
        acceptedButtons: Qt.NoButton
    }

    RowLayout {
        anchors.fill: parent
        anchors.leftMargin: Theme.marginLeft
        anchors.rightMargin: Theme.marginLeft
        anchors.topMargin: 12
        spacing: 12

        // Clean pill tabs matching #filters / .chip
        ListView {
            id: tabList
            Layout.fillWidth: true
            Layout.preferredHeight: 46
            orientation: ListView.Horizontal
            spacing: 8
            clip: true
            boundsBehavior: Flickable.StopAtBounds
            model: root.tabs

            onCurrentIndexChanged: positionViewAtIndex(currentIndex, ListView.Contain)

            delegate: Item {
                required property var modelData
                required property int index
                readonly property bool isActive: index === root.activeTabIndex
                readonly property bool isKeyFocus: root.focusActive && index === root.focusTabIndex

                implicitWidth: Math.max(82, chipLabel.implicitWidth + 32)
                height: 44

                // Soft purple-cyan outer aura when keyboard/controller focused (matches screenshot Steam chip)
                Rectangle {
                    visible: isKeyFocus
                    anchors.centerIn: pillBody
                    width: pillBody.width + 10
                    height: pillBody.height + 10
                    radius: 23
                    color: "transparent"
                    border.width: 3
                    border.color: Qt.rgba(Theme.accent2.r, Theme.accent2.g, Theme.accent2.b, 0.72)
                }

                Rectangle {
                    id: pillBody
                    anchors.centerIn: parent
                    width: parent.implicitWidth
                    height: 36
                    radius: 18
                    color: isActive ? Theme.accent : Qt.rgba(16 / 255, 22 / 255, 36 / 255, 0.72)
                    border.width: isKeyFocus ? 2 : (isActive ? 0 : 1)
                    border.color: isKeyFocus ? "#ffffff" : Theme.glassBorder

                    Behavior on color { ColorAnimation { duration: 150 } }

                    Text {
                        id: chipLabel
                        anchors.centerIn: parent
                        text: modelData.label || ""
                        color: isActive ? "#090c12" : (isKeyFocus ? Theme.fg : Theme.fg2)
                        font.family: Theme.fontMain
                        font.pixelSize: 13.5
                        font.weight: isActive ? Font.Bold : Theme.fontWeight
                    }
                }

                MouseArea {
                    anchors.fill: parent
                    onClicked: root.tabSelected(index)
                }
            }
        }

        // Bold Clock + Date matching #clock-widget
        Row {
            spacing: 9
            Layout.leftMargin: 8
            Layout.rightMargin: 6

            Text {
                anchors.verticalCenter: parent.verticalCenter
                text: root.clockText
                color: Theme.fg
                font.family: Theme.fontMain
                font.pixelSize: Theme.hudClockFontSize
                font.weight: Font.Bold
            }
            Text {
                anchors.verticalCenter: parent.verticalCenter
                text: root.dateText
                color: Theme.fg2
                font.family: Theme.fontMain
                font.pixelSize: 14
                font.weight: Font.Medium
            }
        }

        // Compact status icons matching screenshot (#status-icons)
        Row {
            spacing: 7

            // Gamepad connection status square
            Rectangle {
                width: 34
                height: 34
                radius: 10
                color: root.gamepadConnected
                       ? Qt.rgba(Theme.accent.r, Theme.accent.g, Theme.accent.b, 0.14)
                       : Theme.glass
                border.width: 1
                border.color: root.gamepadConnected
                              ? Qt.rgba(Theme.accent.r, Theme.accent.g, Theme.accent.b, 0.35)
                              : Theme.glassBorder

                VectorIcon {
                    anchors.centerIn: parent
                    width: 18
                    height: 18
                    name: "gamepad"
                    strokeColor: root.gamepadConnected ? Theme.accent : Theme.fg2
                    lineWidth: 1.9
                }
            }

            // Volume / Mute square
            Rectangle {
                width: 34
                height: 34
                radius: 10
                color: root.muted
                       ? Qt.rgba(Theme.statusWarn.r, Theme.statusWarn.g, Theme.statusWarn.b, 0.14)
                       : Qt.rgba(Theme.accent.r, Theme.accent.g, Theme.accent.b, 0.14)
                border.width: 1
                border.color: root.muted
                              ? Qt.rgba(Theme.statusWarn.r, Theme.statusWarn.g, Theme.statusWarn.b, 0.4)
                              : Qt.rgba(Theme.accent.r, Theme.accent.g, Theme.accent.b, 0.35)

                VectorIcon {
                    anchors.centerIn: parent
                    width: 17
                    height: 17
                    name: root.muted ? "mute" : "volume"
                    strokeColor: root.muted ? Theme.statusWarn : Theme.accent
                    lineWidth: 1.9
                }

                MouseArea {
                    anchors.fill: parent
                    onClicked: root.audioClicked()
                }
            }
        }

        // Settings gear icon button matching #settings-btn
        Rectangle {
            width: 38
            height: 38
            radius: 11
            color: root.guideOpen
                   ? Theme.accent
                   : Qt.rgba(16 / 255, 22 / 255, 36 / 255, 0.72)
            border.width: (root.focusActive && root.focusTabIndex === root.tabs.length) ? Theme.focusBorderWidth : (root.guideOpen ? 0 : 1)
            border.color: (root.focusActive && root.focusTabIndex === root.tabs.length) ? Theme.focusBorderColor : Theme.glassBorder

            VectorIcon {
                anchors.centerIn: parent
                width: 18
                height: 18
                name: "gear"
                strokeColor: root.guideOpen ? "#090c12" : Theme.fg
                lineWidth: 1.9
            }

            MouseArea {
                anchors.fill: parent
                onClicked: root.settingsRequested()
            }
        }

        // Power icon button matching #power-btn
        Rectangle {
            width: 38
            height: 38
            radius: 11
            color: Qt.rgba(16 / 255, 22 / 255, 36 / 255, 0.72)
            border.width: (root.focusActive && root.focusTabIndex === root.tabs.length + 1) ? Theme.focusBorderWidth : 1
            border.color: (root.focusActive && root.focusTabIndex === root.tabs.length + 1) ? Theme.focusBorderColor : Theme.glassBorder

            VectorIcon {
                anchors.centerIn: parent
                width: 17
                height: 17
                name: "power"
                strokeColor: Theme.fg
                lineWidth: 2.0
            }

            MouseArea {
                anchors.fill: parent
                onClicked: root.powerRequested()
            }
        }
    }

    onFocusTabIndexChanged: {
        if (focusTabIndex >= 0 && focusTabIndex < tabList.count) {
            tabList.currentIndex = focusTabIndex
        }
    }
    onActiveTabIndexChanged: {
        if (activeTabIndex >= 0 && activeTabIndex < tabList.count) {
            tabList.currentIndex = activeTabIndex
        }
    }
}
