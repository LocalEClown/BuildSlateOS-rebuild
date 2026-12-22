import QtQuick
import "../tokens"

// Bottom Centered Glass Dock matching screenshots v0.5.8__1__ / v0.5.8__2__:
// All icons are circular (54x54), vertical divider separates pinned user apps from
// soft cyan/purple tinted utility circles with crisp vector icons.
Item {
    id: root
    property var dockItems: []
    property bool focusActive: false
    property int focusIndex: 0
    property bool updateAvailable: false
    property string legacyVersion: "0.7.41"

    // Pinned real apps + 4 utility circles: Apps/Guide, Updates, Legacy, Settings
    readonly property int totalCount: dockItems.length + 4

    signal itemActivated(int idx)
    signal guideRequested()
    signal updateRequested()
    signal switchLegacyRequested()

    implicitHeight: 80
    implicitWidth: dockRow.implicitWidth + 42

    // Obsidian translucent glass pill matching #dock
    Rectangle {
        anchors.fill: parent
        radius: 30
        color: Qt.rgba(16 / 255, 22 / 255, 38 / 255, 0.72)
        border.width: 1
        border.color: Qt.rgba(140 / 255, 175 / 255, 255 / 255, 0.16)

        Row {
            id: dockRow
            anchors.centerIn: parent
            spacing: 13

            // Real pinned/favorite apps & games — ALL circular like Plex/YouTube/AudioRelay
            Repeater {
                model: root.dockItems
                delegate: Item {
                    required property var modelData
                    required property int index
                    readonly property bool isFocused: root.focusActive && root.focusIndex === index
                    width: 54
                    height: 54

                    // Floating tooltip label above focused dock tile
                    Rectangle {
                        visible: isFocused
                        anchors.bottom: tileBox.top
                        anchors.bottomMargin: 14
                        anchors.horizontalCenter: parent.horizontalCenter
                        implicitWidth: tipLbl.implicitWidth + 20
                        implicitHeight: 26
                        radius: 9
                        color: Theme.panel
                        border.width: 1
                        border.color: Theme.glassBorder

                        Text {
                            id: tipLbl
                            anchors.centerIn: parent
                            text: modelData.title || ""
                            color: Theme.fg
                            font.family: Theme.fontMain
                            font.pixelSize: 11.5
                            font.weight: Theme.fontWeight
                        }
                    }

                    Rectangle {
                        id: tileBox
                        anchors.fill: parent
                        radius: 27
                        clip: true
                        color: modelData.color || Theme.panelSolid
                        border.width: isFocused ? 3 : 1
                        border.color: isFocused ? Theme.accent : Qt.rgba(1, 1, 1, 0.12)
                        transform: Translate { y: isFocused ? -11 : 0 }
                        scale: isFocused ? 1.22 : 1.0
                        Behavior on scale { NumberAnimation { duration: 180; easing.type: Easing.OutBack } }

                        Text {
                            anchors.centerIn: parent
                            visible: dockImg.status !== Image.Ready
                            text: modelData.initial || "?"
                            color: "#ffffff"
                            font.family: Theme.fontMain
                            font.pixelSize: 21
                            font.weight: Font.Bold
                        }

                        Image {
                            id: dockImg
                            anchors.fill: parent
                            source: modelData.gridUrl || ""
                            fillMode: Image.PreserveAspectCrop
                            asynchronous: true
                            cache: true
                            visible: status === Image.Ready
                        }
                    }

                    MouseArea {
                        anchors.fill: parent
                        onClicked: root.itemActivated(index)
                    }
                }
            }

            // Hairline vertical divider matching screenshot dock
            Rectangle {
                visible: root.dockItems.length > 0
                width: 1
                height: 30
                anchors.verticalCenter: parent.verticalCenter
                color: Qt.rgba(1, 1, 1, 0.16)
            }

            // Utility circles matching signature cyan-to-purple gradient circles with vector icons
            Repeater {
                model: [
                    { icon: "apps", label: "Quick Guide", kind: "guide" },
                    { icon: "update", label: root.updateAvailable ? "Update Ready" : "Updates", kind: "update" },
                    { icon: "legacy", label: "Switch to v" + root.legacyVersion, kind: "legacy" },
                    { icon: "gear", label: "Menu & Settings", kind: "guide" }
                ]
                delegate: Item {
                    required property var modelData
                    required property int index
                    readonly property int globalIdx: root.dockItems.length + index
                    readonly property bool isFocused: root.focusActive && root.focusIndex === globalIdx
                    width: 54
                    height: 54

                    Rectangle {
                        visible: isFocused
                        anchors.bottom: utilCircle.top
                        anchors.bottomMargin: 14
                        anchors.horizontalCenter: parent.horizontalCenter
                        implicitWidth: utilTip.implicitWidth + 20
                        implicitHeight: 26
                        radius: 9
                        color: Theme.panel
                        border.width: 1
                        border.color: Theme.glassBorder

                        Text {
                            id: utilTip
                            anchors.centerIn: parent
                            text: modelData.label
                            color: Theme.fg
                            font.family: Theme.fontMain
                            font.pixelSize: 11.5
                            font.weight: Theme.fontWeight
                        }
                    }

                    Rectangle {
                        id: utilCircle
                        anchors.fill: parent
                        radius: 27
                        gradient: Gradient {
                            GradientStop { position: 0.0; color: Qt.rgba(110 / 255, 231 / 255, 255 / 255, 0.20) }
                            GradientStop { position: 1.0; color: Qt.rgba(168 / 255, 85 / 255, 247 / 255, 0.24) }
                        }
                        border.width: isFocused ? 3 : 1
                        border.color: isFocused
                                      ? Theme.accent
                                      : (modelData.kind === "update" && root.updateAvailable
                                         ? Theme.accent
                                         : Qt.rgba(110 / 255, 231 / 255, 255 / 255, 0.30))
                        scale: isFocused ? 1.22 : 1.0
                        transform: Translate { y: isFocused ? -11 : 0 }
                        Behavior on scale { NumberAnimation { duration: 180; easing.type: Easing.OutBack } }

                        VectorIcon {
                            anchors.centerIn: parent
                            width: 24
                            height: 24
                            name: modelData.icon
                            strokeColor: Theme.accent
                            lineWidth: 2.0
                        }

                        // Small live badge when an update is available
                        Rectangle {
                            visible: modelData.kind === "update" && root.updateAvailable
                            width: 10
                            height: 10
                            radius: 5
                            color: Theme.statusPass
                            border.width: 1.5
                            border.color: "#090c12"
                            anchors.top: parent.top
                            anchors.right: parent.right
                            anchors.margins: 2
                        }
                    }

                    MouseArea {
                        anchors.fill: parent
                        onClicked: {
                            if (modelData.kind === "guide") root.guideRequested()
                            else if (modelData.kind === "update") root.updateRequested()
                            else root.switchLegacyRequested()
                        }
                    }
                }
            }
        }
    }
}
