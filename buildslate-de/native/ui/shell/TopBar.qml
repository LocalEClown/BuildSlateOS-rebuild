import QtQuick
import QtQuick.Layouts
import "../tokens"

// Top Bar with bumper tabs matching buildslate-de/styles.css (#top, #filters, .chip)
Item {
    id: root
    implicitHeight: 68

    property var tabs: []
    property int activeTabIndex: 0
    property int focusTabIndex: 0
    property bool focusActive: false
    property string clockText: ""
    property string dateText: ""
    property bool wifiEnabled: false
    property bool wifiAvailable: false
    property bool bluetoothEnabled: false
    property bool bluetoothAvailable: false
    property bool muted: false
    property int volume: 100
    property bool guideOpen: false
    property string versionText: ""

    signal tabSelected(int idx)
    signal guideRequested()

    RowLayout {
        anchors.fill: parent
        anchors.leftMargin: Theme.marginLeft
        anchors.rightMargin: Theme.marginLeft
        spacing: 14

        // LB hint badge
        Rectangle {
            visible: root.tabs.length > 1
            implicitWidth: 34
            implicitHeight: 26
            radius: 7
            color: Theme.hintBg
            border.width: 1
            border.color: Theme.glassBorder
            Text {
                anchors.centerIn: parent
                text: "LB"
                color: Theme.fg2
                font.family: Theme.fontMain
                font.pixelSize: 11
                font.weight: Font.Bold
            }
        }

        // Scrollable horizontal bumper tabs strip
        ListView {
            id: tabList
            Layout.fillWidth: true
            Layout.preferredHeight: 40
            orientation: ListView.Horizontal
            spacing: 7
            clip: true
            boundsBehavior: Flickable.StopAtBounds
            model: root.tabs

            onCurrentIndexChanged: positionViewAtIndex(currentIndex, ListView.Contain)

            delegate: Rectangle {
                required property var modelData
                required property int index
                readonly property bool isActive: index === root.activeTabIndex
                readonly property bool isKeyFocus: root.focusActive && index === root.focusTabIndex

                implicitWidth: Math.max(82, chipLabel.implicitWidth + 28)
                height: 36
                anchors.verticalCenter: parent ? parent.verticalCenter : undefined
                radius: 18
                color: isActive ? Theme.accent : Theme.glass
                border.width: isKeyFocus ? Theme.focusBorderWidth : (isActive ? 0 : 1)
                border.color: isKeyFocus
                              ? (isActive ? Theme.fg : Theme.focusBorderColor)
                              : Theme.glassBorder

                Behavior on color { ColorAnimation { duration: 150 } }

                Text {
                    id: chipLabel
                    anchors.centerIn: parent
                    text: modelData.label || ""
                    color: isActive ? "#090c12" : (isKeyFocus ? Theme.fg : Theme.fg2)
                    font.family: Theme.fontMain
                    font.pixelSize: 14
                    font.weight: isActive ? Font.Bold : Theme.fontWeight
                }

                MouseArea {
                    anchors.fill: parent
                    onClicked: root.tabSelected(index)
                }
            }
        }

        // RB hint badge
        Rectangle {
            visible: root.tabs.length > 1
            implicitWidth: 34
            implicitHeight: 26
            radius: 7
            color: Theme.hintBg
            border.width: 1
            border.color: Theme.glassBorder
            Text {
                anchors.centerIn: parent
                text: "RB"
                color: Theme.fg2
                font.family: Theme.fontMain
                font.pixelSize: 11
                font.weight: Font.Bold
            }
        }

        // Compact status icons matching #status-icons
        Row {
            spacing: 6
            visible: root.wifiAvailable || root.bluetoothAvailable || true

            Rectangle {
                visible: root.wifiAvailable
                width: 34
                height: 34
                radius: 10
                color: Theme.glass
                border.width: 1
                border.color: Theme.glassBorder
                Text {
                    anchors.centerIn: parent
                    text: root.wifiEnabled ? "WiFi" : "NoWi"
                    color: root.wifiEnabled ? Theme.accent : Theme.fg2
                    font.family: Theme.fontMain
                    font.pixelSize: 9
                    font.weight: Font.Bold
                }
            }

            Rectangle {
                visible: root.bluetoothAvailable
                width: 34
                height: 34
                radius: 10
                color: Theme.glass
                border.width: 1
                border.color: Theme.glassBorder
                Text {
                    anchors.centerIn: parent
                    text: "BT"
                    color: root.bluetoothEnabled ? Theme.accent : Theme.fg2
                    font.family: Theme.fontMain
                    font.pixelSize: 10
                    font.weight: Font.Bold
                }
            }

            Rectangle {
                width: 50
                height: 34
                radius: 10
                color: Theme.glass
                border.width: 1
                border.color: Theme.glassBorder
                Text {
                    anchors.centerIn: parent
                    text: root.muted ? "MUTE" : (root.volume + "%")
                    color: root.muted ? Theme.statusWarn : Theme.fg2
                    font.family: Theme.fontMain
                    font.pixelSize: 10
                    font.weight: Font.Bold
                }
            }
        }

        // Clock & date matching #clock-widget
        Row {
            spacing: 8
            Layout.leftMargin: 4
            Text {
                anchors.verticalCenter: parent.verticalCenter
                text: root.clockText
                color: Theme.fg
                font.family: Theme.fontMain
                font.pixelSize: Theme.hudClockFontSize
                font.weight: Font.Bold
            }
            Text {
                id: dateLbl
                anchors.verticalCenter: parent.verticalCenter
                text: root.dateText
                color: Theme.fg2
                font.family: Theme.fontMain
                font.pixelSize: 13
                font.weight: Font.Medium
            }
        }

        // Menu / Quick Guide button matching .top-icon-btn
        Rectangle {
            id: guideBtn
            implicitWidth: 96
            implicitHeight: 38
            radius: 11
            color: root.guideOpen ? Theme.accent : Theme.glass
            border.width: (root.focusActive && root.focusTabIndex >= root.tabs.length) ? Theme.focusBorderWidth : (root.guideOpen ? 0 : 1)
            border.color: (root.focusActive && root.focusTabIndex >= root.tabs.length) ? Theme.focusBorderColor : Theme.glassBorder

            Row {
                anchors.centerIn: parent
                spacing: 6
                Text {
                    text: "≡"
                    color: root.guideOpen ? "#090c12" : Theme.fg
                    font.pixelSize: 16
                    font.weight: Font.Bold
                }
                Text {
                    text: "Menu"
                    color: root.guideOpen ? "#090c12" : Theme.fg
                    font.family: Theme.fontMain
                    font.pixelSize: 14
                    font.weight: Theme.fontWeight
                }
            }

            MouseArea {
                anchors.fill: parent
                onClicked: root.guideRequested()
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
