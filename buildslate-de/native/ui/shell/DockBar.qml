import QtQuick
import "../tokens"

// Bottom Favorites Dock matching buildslate-de/styles.css (#dock, .dk, .dk.focus)
Item {
    id: root
    property var dockItems: []        // real pinned/favorite games & apps from config.json
    property bool focusActive: false
    property int focusIndex: 0
    property bool updateAvailable: false
    property string legacyVersion: "0.7.41"

    // Combined count = real pinned items + 3 utility circles (Guide Menu, Check Updates, Old Version)
    readonly property int totalCount: dockItems.length + 3

    signal itemActivated(int idx)
    signal guideRequested()
    signal updateRequested()
    signal switchLegacyRequested()

    implicitHeight: 82
    implicitWidth: dockRow.implicitWidth + 40

    // Translucent glass pill container
    Rectangle {
        anchors.fill: parent
        radius: 30
        color: Theme.glass
        border.width: 1
        border.color: Theme.glassBorder

        Row {
            id: dockRow
            anchors.centerIn: parent
            spacing: 14

            // Real pinned/favorite games & apps
            Repeater {
                model: root.dockItems
                delegate: Item {
                    required property var modelData
                    required property int index
                    readonly property bool isFocused: root.focusActive && root.focusIndex === index
                    width: 54
                    height: 54

                    // Floating tooltip above focused dock icon
                    Rectangle {
                        visible: isFocused
                        anchors.bottom: tileBox.top
                        anchors.bottomMargin: 12
                        anchors.horizontalCenter: parent.horizontalCenter
                        implicitWidth: tipLbl.implicitWidth + 18
                        implicitHeight: 24
                        radius: 8
                        color: Theme.panel
                        border.width: 1
                        border.color: Theme.glassBorder

                        Text {
                            id: tipLbl
                            anchors.centerIn: parent
                            text: modelData.title || ""
                            color: Theme.fg
                            font.family: Theme.fontMain
                            font.pixelSize: 11
                            font.weight: Theme.fontWeight
                        }
                    }

                    Rectangle {
                        id: tileBox
                        anchors.fill: parent
                        radius: (modelData.type === "app") ? 27 : 16
                        clip: true
                        color: modelData.color || Theme.panelSolid
                        border.width: isFocused ? 3 : 1
                        border.color: isFocused ? Theme.accent : Theme.glassBorder
                        transform: Translate { y: isFocused ? -10 : 0 }
                        scale: isFocused ? 1.2 : 1.0
                        Behavior on scale { NumberAnimation { duration: 180; easing.type: Easing.OutBack } }

                        Text {
                            anchors.centerIn: parent
                            visible: dockImg.status !== Image.Ready
                            text: modelData.initial || "?"
                            color: "#ffffff"
                            font.family: Theme.fontMain
                            font.pixelSize: 22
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

            // Divider between real pinned items and utility icons
            Rectangle {
                visible: root.dockItems.length > 0
                width: 1
                height: 32
                anchors.verticalCenter: parent.verticalCenter
                color: Theme.glassBorder
            }

            // Utility circle buttons: Guide Menu, Updates, Switch Back to v0.7.41
            Repeater {
                model: [
                    { glyph: "≡", label: "Guide Menu", kind: "guide" },
                    { glyph: "↻", label: root.updateAvailable ? "Update Ready" : "Updates", kind: "update" },
                    { glyph: "↩", label: "v" + root.legacyVersion, kind: "legacy" }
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
                        anchors.bottomMargin: 12
                        anchors.horizontalCenter: parent.horizontalCenter
                        implicitWidth: utilTip.implicitWidth + 18
                        implicitHeight: 24
                        radius: 8
                        color: Theme.panel
                        border.width: 1
                        border.color: Theme.glassBorder

                        Text {
                            id: utilTip
                            anchors.centerIn: parent
                            text: modelData.label
                            color: Theme.fg
                            font.family: Theme.fontMain
                            font.pixelSize: 11
                            font.weight: Theme.fontWeight
                        }
                    }

                    Rectangle {
                        id: utilCircle
                        anchors.fill: parent
                        radius: 27
                        color: Theme.panelSolid
                        border.width: isFocused ? 3 : 1
                        border.color: isFocused
                                      ? Theme.accent
                                      : (modelData.kind === "update" && root.updateAvailable ? Theme.accent : Theme.glassBorder)
                        scale: isFocused ? 1.2 : 1.0
                        transform: Translate { y: isFocused ? -10 : 0 }
                        Behavior on scale { NumberAnimation { duration: 180; easing.type: Easing.OutBack } }

                        Text {
                            anchors.centerIn: parent
                            text: modelData.glyph
                            color: (modelData.kind === "update" && root.updateAvailable) ? Theme.accent : Theme.fg
                            font.family: Theme.fontMain
                            font.pixelSize: 22
                            font.weight: Font.Bold
                        }

                        // Small notification dot when an update is available
                        Rectangle {
                            visible: modelData.kind === "update" && root.updateAvailable
                            width: 10
                            height: 10
                            radius: 5
                            color: Theme.statusPass
                            anchors.top: parent.top
                            anchors.right: parent.right
                            anchors.margins: 3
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
