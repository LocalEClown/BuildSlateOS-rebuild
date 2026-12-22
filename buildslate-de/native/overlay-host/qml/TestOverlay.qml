import QtQuick
import QtQuick.Layouts
import QtQuick.Window

// Phase N0-B click-through test overlay matching v0.7.41 dark tokens.
// Floats on Wayland LayerOverlay above fullscreen games with no black flash.
Window {
    id: overlay
    width: 380
    height: 92
    minimumWidth: 380
    minimumHeight: 92
    maximumWidth: 380
    maximumHeight: 92
    visible: false
    color: "transparent"
    flags: Qt.FramelessWindowHint | Qt.NoDropShadowWindowHint

    // Exact v0.7.41 Dark tokens (standalone so overlay helper needs no extra import paths)
    readonly property color panelColor: Qt.rgba(18 / 255, 22 / 255, 32 / 255, 0.94)
    readonly property color borderColor: "#6ee7ff"
    readonly property color fgColor: "#f2f4f8"
    readonly property color fg2Color: Qt.rgba(242 / 255, 244 / 255, 248 / 255, 0.58)

    Item {
        anchors.fill: parent
        focus: overlayInteractive
        Keys.onEscapePressed: Qt.quit()

        Rectangle {
            anchors.fill: parent
            radius: 14
            color: overlay.panelColor
            border.width: 2
            border.color: overlay.borderColor

            RowLayout {
                anchors.fill: parent
                anchors.leftMargin: 18
                anchors.rightMargin: 18
                spacing: 14

                Rectangle {
                    width: 12
                    height: 12
                    radius: 6
                    color: "#34d399"
                }

                ColumnLayout {
                    Layout.fillWidth: true
                    spacing: 2

                    Text {
                        text: "BuildSlateOS Native Overlay Proof"
                        color: overlay.fgColor
                        font.family: "sans-serif"
                        font.pixelSize: 15
                        font.weight: Font.DemiBold
                    }
                    Text {
                        text: overlayInteractive
                              ? "LayerOverlay • OnDemand focus (Esc to close)"
                              : "LayerOverlay • Click-through (" + overlayDurationSec + "s)"
                        color: overlay.fg2Color
                        font.family: "sans-serif"
                        font.pixelSize: 12
                    }
                }
            }
        }
    }
}
