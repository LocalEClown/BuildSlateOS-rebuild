import QtQuick
import QtQuick.Layouts
import tokens 1.0

// Read-only ProDesk environment self-check view (Phase N0-B).
// Displays real PASS / WARN / FAIL / UNSURE probe results without faking any status.
Item {
    id: root
    property var checks: []
    property var summary: ({ PASS: 0, WARN: 0, FAIL: 0, UNSURE: 0 })
    property string statusMessage: ""
    property bool active: false
    property int focusedIndex: 0 // 0 = Refresh, 1 = Launch Test Overlay

    signal refreshRequested()
    signal testOverlayRequested()
    signal focusTopBarRequested()
    signal closeRequested()

    // Explicit controller focus handlers
    function handleLeft() {
        if (focusedIndex > 0) focusedIndex -= 1
    }
    function handleRight() {
        if (focusedIndex < 1) focusedIndex += 1
    }
    function handleUp() {
        focusTopBarRequested()
    }
    function handleDown() {
        if (checkList.count > 0 && checkList.currentIndex < checkList.count - 1) {
            checkList.currentIndex += 1
            checkList.positionViewAtIndex(checkList.currentIndex, ListView.Contain)
        }
    }
    function handleConfirm() {
        if (focusedIndex === 0) refreshRequested()
        else testOverlayRequested()
    }

    ColumnLayout {
        anchors.fill: parent
        spacing: 20

        // Summary strip + action buttons
        RowLayout {
            Layout.fillWidth: true
            spacing: 14

            Repeater {
                model: [
                    { key: "PASS", label: "PASS", color: Theme.statusPass },
                    { key: "WARN", label: "WARN", color: Theme.statusWarn },
                    { key: "FAIL", label: "FAIL", color: Theme.statusFail },
                    { key: "UNSURE", label: "UNSURE", color: Theme.statusUnsure }
                ]
                delegate: Rectangle {
                    required property var modelData
                    implicitWidth: 112
                    implicitHeight: 42
                    radius: 10
                    color: Theme.glass
                    border.width: 1
                    border.color: Theme.glassBorder

                    RowLayout {
                        anchors.centerIn: parent
                        spacing: 8
                        Rectangle {
                            width: 10
                            height: 10
                            radius: 5
                            color: modelData.color
                        }
                        Text {
                            text: modelData.label + " " + (root.summary[modelData.key] || 0)
                            color: Theme.fg
                            font.family: Theme.fontMain
                            font.pixelSize: Theme.hudTopbarFontSize
                            font.weight: Theme.fontWeight
                        }
                    }
                }
            }

            Item { Layout.fillWidth: true }

            // Button 0: Refresh Checks
            Rectangle {
                id: refreshBtn
                implicitWidth: 170
                implicitHeight: 46
                radius: Theme.cardRadius
                color: (root.active && root.focusedIndex === 0) ? Theme.panelSolid : Theme.glass
                border.width: (root.active && root.focusedIndex === 0) ? Theme.focusBorderWidth : 1
                border.color: (root.active && root.focusedIndex === 0) ? Theme.focusBorderColor : Theme.glassBorder
                scale: (root.active && root.focusedIndex === 0) ? 1.04 : 1.0
                Behavior on scale { NumberAnimation { duration: 140; easing.type: Easing.OutCubic } }

                Text {
                    anchors.centerIn: parent
                    text: "Refresh Checks"
                    color: Theme.fg
                    font.family: Theme.fontMain
                    font.pixelSize: Theme.hudTopbarFontSize
                    font.weight: Theme.fontWeight
                }
                MouseArea {
                    anchors.fill: parent
                    onClicked: {
                        root.focusedIndex = 0
                        root.refreshRequested()
                    }
                }
            }

            // Button 1: Launch Test Overlay
            Rectangle {
                id: overlayBtn
                implicitWidth: 220
                implicitHeight: 46
                radius: Theme.cardRadius
                color: (root.active && root.focusedIndex === 1) ? Theme.panelSolid : Theme.glass
                border.width: (root.active && root.focusedIndex === 1) ? Theme.focusBorderWidth : 1
                border.color: (root.active && root.focusedIndex === 1) ? Theme.focusBorderColor : Theme.glassBorder
                scale: (root.active && root.focusedIndex === 1) ? 1.04 : 1.0
                Behavior on scale { NumberAnimation { duration: 140; easing.type: Easing.OutCubic } }

                Text {
                    anchors.centerIn: parent
                    text: "Test Layer-Shell Overlay"
                    color: Theme.fg
                    font.family: Theme.fontMain
                    font.pixelSize: Theme.hudTopbarFontSize
                    font.weight: Theme.fontWeight
                }
                MouseArea {
                    anchors.fill: parent
                    onClicked: {
                        root.focusedIndex = 1
                        root.testOverlayRequested()
                    }
                }
            }

            Rectangle {
                implicitWidth: 112
                implicitHeight: 46
                radius: Theme.cardRadius
                color: Theme.glass
                border.width: 1
                border.color: Theme.glassBorder

                Text {
                    anchors.centerIn: parent
                    text: "Close (B)"
                    color: Theme.fg
                    font.family: Theme.fontMain
                    font.pixelSize: Theme.hudTopbarFontSize
                    font.weight: Theme.fontWeight
                }
                MouseArea {
                    anchors.fill: parent
                    cursorShape: Qt.PointingHandCursor
                    onClicked: root.closeRequested()
                }
            }
        }

        Text {
            visible: root.statusMessage.length > 0
            text: root.statusMessage
            color: Theme.accent
            font.family: Theme.fontMain
            font.pixelSize: 14
            font.weight: Theme.fontWeight
            Layout.fillWidth: true
            wrapMode: Text.WordWrap
        }

        // Scrollable read-only check list
        ListView {
            id: checkList
            Layout.fillWidth: true
            Layout.fillHeight: true
            clip: true
            spacing: 10
            model: root.checks
            boundsBehavior: Flickable.StopAtBounds

            delegate: Rectangle {
                required property var modelData
                required property int index
                width: checkList.width
                height: 68
                radius: Theme.cardRadius
                color: Theme.panel
                border.width: 1
                border.color: Theme.glassBorder

                RowLayout {
                    anchors.fill: parent
                    anchors.leftMargin: 20
                    anchors.rightMargin: 20
                    spacing: 16

                    Rectangle {
                        implicitWidth: 84
                        implicitHeight: 30
                        radius: 8
                        color: Qt.rgba(
                            Theme.statusColor(modelData.status).r,
                            Theme.statusColor(modelData.status).g,
                            Theme.statusColor(modelData.status).b,
                            0.18
                        )
                        border.width: 1
                        border.color: Theme.statusColor(modelData.status)

                        Text {
                            anchors.centerIn: parent
                            text: modelData.status
                            color: Theme.statusColor(modelData.status)
                            font.family: Theme.fontMain
                            font.pixelSize: 13
                            font.weight: Theme.fontWeight
                        }
                    }

                    ColumnLayout {
                        Layout.fillWidth: true
                        spacing: 3

                        Text {
                            text: modelData.label + "  •  " + modelData.group
                            color: Theme.fg
                            font.family: Theme.fontMain
                            font.pixelSize: 15
                            font.weight: Theme.fontWeight
                            elide: Text.ElideRight
                            Layout.fillWidth: true
                        }
                        Text {
                            text: modelData.detail
                            color: Theme.fg2
                            font.family: Theme.fontMain
                            font.pixelSize: 13
                            font.weight: Font.Normal
                            elide: Text.ElideRight
                            Layout.fillWidth: true
                        }
                    }
                }
            }
        }
    }
}
