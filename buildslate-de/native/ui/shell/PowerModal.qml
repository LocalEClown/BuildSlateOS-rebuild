import QtQuick
import QtQuick.Layouts
import tokens 1.0

// Exact 1:1 port of .power-panel (styles.css lines 6017-6092)
Item {
    id: powerModal
    property bool open: false
    property int focusedIndex: 0
    property string confirmActionId: ""
    property string confirmLabel: ""
    property real uiScale: 1.0

    signal closeRequested()
    signal actionConfirmed(string actionId)

    readonly property var actions: [
        { id: "sleep", title: "Sleep / Suspend", desc: "Low-power standby mode", danger: false },
        { id: "restart", title: "Restart Shell", desc: "Reload BuildSlateDE UI", danger: false },
        { id: "logout", title: "Log Out", desc: "Return to Linux login screen", danger: false },
        { id: "reboot", title: "Restart PC", desc: "Reboot this computer", danger: true },
        { id: "shutdown", title: "Shut Down", desc: "Power off completely", danger: true }
    ]

    function resetState() {
        focusedIndex = 0
        confirmActionId = ""
        confirmLabel = ""
    }

    function moveFocus(delta) {
        if (confirmActionId !== "") {
            focusedIndex = focusedIndex === 0 ? 1 : 0
            return
        }
        focusedIndex = (focusedIndex + delta + actions.length) % actions.length
    }

    function triggerFocused() {
        if (confirmActionId !== "") {
            if (focusedIndex === 1) {
                var act = confirmActionId
                resetState()
                actionConfirmed(act)
            } else {
                confirmActionId = ""
                confirmLabel = ""
                focusedIndex = 0
            }
            return
        }
        if (focusedIndex >= 0 && focusedIndex < actions.length) {
            var item = actions[focusedIndex]
            if (item.danger) {
                confirmActionId = item.id
                confirmLabel = item.title
                focusedIndex = 1
            } else {
                actionConfirmed(item.id)
            }
        }
    }

    function handleBack() {
        if (confirmActionId !== "") {
            confirmActionId = ""
            confirmLabel = ""
            focusedIndex = 0
        } else {
            closeRequested()
        }
    }

    anchors.fill: parent
    visible: open
    z: 95

    Rectangle {
        anchors.fill: parent
        color: Qt.rgba(0, 0, 0, 0.62)
        MouseArea {
            anchors.fill: parent
            onClicked: powerModal.closeRequested()
        }
    }

    Rectangle {
        anchors.centerIn: parent
        width: Math.min(Math.round(620 * powerModal.uiScale), Math.round(parent.width * 0.92))
        height: contentCol.implicitHeight + Math.round(48 * powerModal.uiScale)
        radius: Math.round(22 * powerModal.uiScale)
        color: Theme.panelSolid
        border.width: 1
        border.color: Theme.glassBorder

        MouseArea { anchors.fill: parent }

        ColumnLayout {
            id: contentCol
            anchors.left: parent.left
            anchors.right: parent.right
            anchors.top: parent.top
            anchors.margins: Math.round(24 * powerModal.uiScale)
            spacing: Math.round(16 * powerModal.uiScale)

            RowLayout {
                Layout.fillWidth: true
                ColumnLayout {
                    Layout.fillWidth: true
                    spacing: Math.round(3 * powerModal.uiScale)
                    Text {
                        text: "Power & Session"
                        color: Theme.fg
                        font.family: Theme.fontFamily
                        font.pixelSize: Math.round(22 * powerModal.uiScale)
                        font.weight: Font.Bold
                    }
                    Text {
                        text: "Choose a power or session action"
                        color: Theme.fg2
                        font.family: Theme.fontFamily
                        font.pixelSize: Math.round(13 * powerModal.uiScale)
                    }
                }

                Rectangle {
                    Layout.preferredWidth: Math.round(78 * powerModal.uiScale)
                    Layout.preferredHeight: Math.round(34 * powerModal.uiScale)
                    radius: Math.round(10 * powerModal.uiScale)
                    color: Theme.glass
                    border.width: 1
                    border.color: Theme.glassBorder

                    Text {
                        anchors.centerIn: parent
                        text: "Close (B)"
                        color: Theme.fg
                        font.family: Theme.fontFamily
                        font.pixelSize: Math.round(12 * powerModal.uiScale)
                        font.weight: Font.DemiBold
                    }
                    MouseArea {
                        anchors.fill: parent
                        cursorShape: Qt.PointingHandCursor
                        onClicked: powerModal.closeRequested()
                    }
                }
            }

            // 2-column action grid (.power-grid)
            GridLayout {
                visible: powerModal.confirmActionId === ""
                Layout.fillWidth: true
                columns: 2
                columnSpacing: Math.round(10 * powerModal.uiScale)
                rowSpacing: Math.round(10 * powerModal.uiScale)

                Repeater {
                    model: powerModal.actions
                    delegate: Rectangle {
                        id: pwrCard
                        required property var modelData
                        required property int index
                        readonly property bool isFoc: powerModal.confirmActionId === "" && powerModal.focusedIndex === index
                        readonly property bool isDanger: Boolean(modelData.danger)

                        Layout.fillWidth: true
                        Layout.columnSpan: index === 4 ? 2 : 1
                        Layout.preferredHeight: Math.round(70 * powerModal.uiScale)
                        radius: Math.round(12 * powerModal.uiScale)
                        color: isDanger ? Qt.rgba(239/255, 68/255, 68/255, 0.09) : Qt.rgba(1, 1, 1, 0.05)
                        border.width: isFoc ? 0 : 1
                        border.color: isDanger ? Qt.rgba(248/255, 113/255, 113/255, 0.34) : Theme.glassBorder
                        gradient: isFoc ? (isDanger ? dangerGrad : normalGrad) : null

                        Gradient {
                            id: normalGrad
                            orientation: Gradient.Horizontal
                            GradientStop { position: 0.0; color: Theme.accent }
                            GradientStop { position: 1.0; color: Theme.accent2 }
                        }
                        Gradient {
                            id: dangerGrad
                            orientation: Gradient.Horizontal
                            GradientStop { position: 0.0; color: "#f87171" }
                            GradientStop { position: 1.0; color: "#ef4444" }
                        }

                        Column {
                            anchors.verticalCenter: parent.verticalCenter
                            anchors.left: parent.left
                            anchors.right: parent.right
                            anchors.leftMargin: Math.round(16 * powerModal.uiScale)
                            anchors.rightMargin: Math.round(16 * powerModal.uiScale)
                            spacing: Math.round(3 * powerModal.uiScale)

                            Text {
                                text: pwrCard.modelData.title
                                color: pwrCard.isFoc ? (pwrCard.isDanger ? "#ffffff" : Theme.accentText) : Theme.fg
                                font.family: Theme.fontFamily
                                font.pixelSize: Math.round(15 * powerModal.uiScale)
                                font.weight: Font.Bold
                            }
                            Text {
                                text: pwrCard.modelData.desc
                                color: pwrCard.isFoc
                                       ? (pwrCard.isDanger ? Qt.rgba(1, 1, 1, 0.88) : Qt.rgba(9/255, 12/255, 18/255, 0.78))
                                       : Theme.fg2
                                font.family: Theme.fontFamily
                                font.pixelSize: Math.round(12 * powerModal.uiScale)
                            }
                        }

                        MouseArea {
                            anchors.fill: parent
                            hoverEnabled: true
                            cursorShape: Qt.PointingHandCursor
                            onEntered: powerModal.focusedIndex = pwrCard.index
                            onClicked: {
                                powerModal.focusedIndex = pwrCard.index
                                powerModal.triggerFocused()
                            }
                        }
                    }
                }
            }

            // Inline Danger Confirmation (.power-confirm-view)
            Rectangle {
                visible: powerModal.confirmActionId !== ""
                Layout.fillWidth: true
                Layout.preferredHeight: Math.round(124 * powerModal.uiScale)
                radius: Math.round(12 * powerModal.uiScale)
                color: Qt.rgba(239/255, 68/255, 68/255, 0.12)
                border.width: 1
                border.color: Qt.rgba(248/255, 113/255, 113/255, 0.45)

                ColumnLayout {
                    anchors.fill: parent
                    anchors.margins: Math.round(16 * powerModal.uiScale)
                    spacing: Math.round(12 * powerModal.uiScale)

                    Text {
                        text: "Confirm " + powerModal.confirmLabel + "?"
                        color: Theme.fg
                        font.family: Theme.fontFamily
                        font.pixelSize: Math.round(16 * powerModal.uiScale)
                        font.weight: Font.Bold
                    }

                    Text {
                        text: "Any unsaved progress in open games or apps may be lost."
                        color: Theme.fg2
                        font.family: Theme.fontFamily
                        font.pixelSize: Math.round(13 * powerModal.uiScale)
                    }

                    RowLayout {
                        Layout.fillWidth: true
                        Item { Layout.fillWidth: true }

                        Rectangle {
                            Layout.preferredWidth: Math.round(110 * powerModal.uiScale)
                            Layout.preferredHeight: Math.round(38 * powerModal.uiScale)
                            radius: Math.round(10 * powerModal.uiScale)
                            color: powerModal.focusedIndex === 0 ? Theme.accent : Theme.glass
                            border.width: powerModal.focusedIndex === 0 ? 0 : 1
                            border.color: Theme.glassBorder

                            Text {
                                anchors.centerIn: parent
                                text: "Cancel"
                                color: powerModal.focusedIndex === 0 ? Theme.accentText : Theme.fg
                                font.family: Theme.fontFamily
                                font.pixelSize: Math.round(13 * powerModal.uiScale)
                                font.weight: Font.Bold
                            }
                            MouseArea {
                                anchors.fill: parent
                                cursorShape: Qt.PointingHandCursor
                                onClicked: powerModal.handleBack()
                            }
                        }

                        Rectangle {
                            Layout.preferredWidth: Math.round(130 * powerModal.uiScale)
                            Layout.preferredHeight: Math.round(38 * powerModal.uiScale)
                            radius: Math.round(10 * powerModal.uiScale)
                            color: powerModal.focusedIndex === 1 ? Theme.dangerStrong : Qt.rgba(239/255, 68/255, 68/255, 0.32)
                            border.width: powerModal.focusedIndex === 1 ? 2 : 1
                            border.color: "#fecaca"

                            Text {
                                anchors.centerIn: parent
                                text: powerModal.confirmLabel
                                color: "#ffffff"
                                font.family: Theme.fontFamily
                                font.pixelSize: Math.round(13 * powerModal.uiScale)
                                font.weight: Font.Bold
                            }
                            MouseArea {
                                anchors.fill: parent
                                cursorShape: Qt.PointingHandCursor
                                onClicked: {
                                    powerModal.focusedIndex = 1
                                    powerModal.triggerFocused()
                                }
                            }
                        }
                    }
                }
            }
        }
    }
}
