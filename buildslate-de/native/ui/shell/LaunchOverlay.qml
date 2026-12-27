import QtQuick
import QtQuick.Layouts
import tokens 1.0

// Exact 1:1 port of Web UI #launch-active-overlay (cinematic game launch & loading screen)
Item {
    id: launchOv
    property bool open: false
    property var itemData: ({})
    property string statusText: "Launching…"
    property int focusedBtn: 0 // 0 = Return to Launcher, 1 = Force Stop
    property real uiScale: 1.0

    signal returnRequested()
    signal forceStopRequested()

    function moveFocus(delta) {
        focusedBtn = (focusedBtn + delta + 2) % 2
    }

    function triggerFocused() {
        if (focusedBtn === 0) returnRequested()
        else forceStopRequested()
    }

    anchors.fill: parent
    visible: open || opacity > 0.01
    opacity: open ? 1.0 : 0.0
    z: 140

    Behavior on opacity { NumberAnimation { duration: 260; easing.type: Easing.OutCubic } }

    // Dark base
    Rectangle {
        anchors.fill: parent
        color: "#070910"
    }

    // Full-bleed game hero art behind launch screen
    Image {
        anchors.fill: parent
        source: String(launchOv.itemData.heroUrl || launchOv.itemData.gridUrl || "")
        fillMode: Image.PreserveAspectCrop
        asynchronous: true
        smooth: true
        opacity: 0.34
    }

    // Cinema radial & vertical scrim
    Rectangle {
        anchors.fill: parent
        gradient: Gradient {
            GradientStop { position: 0.0; color: Qt.rgba(7/255, 9/255, 16/255, 0.58) }
            GradientStop { position: 0.55; color: Qt.rgba(7/255, 9/255, 16/255, 0.80) }
            GradientStop { position: 1.0; color: Qt.rgba(7/255, 9/255, 16/255, 0.96) }
        }
    }

    MouseArea { anchors.fill: parent }

    // Center Launch Card
    Column {
        anchors.centerIn: parent
        spacing: Math.round(24 * launchOv.uiScale)
        width: Math.min(Math.round(520 * launchOv.uiScale), parent.width - Math.round(64 * launchOv.uiScale))

        // Rounded 2:3 Cover Art Poster with cyan-purple glow
        Item {
            anchors.horizontalCenter: parent.horizontalCenter
            width: Math.round(186 * launchOv.uiScale)
            height: Math.round(278 * launchOv.uiScale)

            Rectangle {
                anchors.fill: parent
                anchors.margins: -Math.round(18 * launchOv.uiScale)
                radius: Math.round(30 * launchOv.uiScale)
                color: Theme.withAlpha(Theme.accent, 0.16)
            }
            Rectangle {
                anchors.fill: parent
                anchors.margins: -Math.round(8 * launchOv.uiScale)
                radius: Math.round(22 * launchOv.uiScale)
                color: Theme.withAlpha(Theme.accent2, 0.24)
            }
            Rectangle {
                anchors.fill: parent
                radius: Math.round(16 * launchOv.uiScale)
                color: launchOv.itemData.color || Theme.panelSolid
                border.width: 2
                border.color: Theme.withAlpha(Theme.accent, 0.72)

                Image {
                    anchors.fill: parent
                    source: String(launchOv.itemData.gridRoundedUrl || launchOv.itemData.gridUrl || "")
                    fillMode: Image.PreserveAspectCrop
                    asynchronous: true
                    smooth: true
                }
            }
        }

        // Logo or Title
        Item {
            anchors.horizontalCenter: parent.horizontalCenter
            width: parent.width
            height: Math.round(62 * launchOv.uiScale)

            Image {
                id: launchLogo
                anchors.centerIn: parent
                width: Math.min(parent.width, Math.round(320 * launchOv.uiScale))
                height: Math.round(60 * launchOv.uiScale)
                source: String(launchOv.itemData.logoUrl || "")
                fillMode: Image.PreserveAspectFit
                asynchronous: true
                smooth: true
            }

            Text {
                visible: launchLogo.status !== Image.Ready
                anchors.centerIn: parent
                width: parent.width
                horizontalAlignment: Text.AlignHCenter
                text: String(launchOv.itemData.title || "Launching Game")
                color: "#ffffff"
                font.family: Theme.fontFamily
                font.pixelSize: Math.round(30 * launchOv.uiScale)
                font.weight: Font.Bold
                elide: Text.ElideRight
            }
        }

        // Animated Spinner + Status text
        Row {
            anchors.horizontalCenter: parent.horizontalCenter
            spacing: Math.round(12 * launchOv.uiScale)

            Canvas {
                id: spinnerCanvas
                width: Math.round(24 * launchOv.uiScale)
                height: width
                anchors.verticalCenter: parent.verticalCenter
                property real angle: 0

                NumberAnimation on angle {
                    running: launchOv.open
                    from: 0
                    to: 360
                    duration: 950
                    loops: Animation.Infinite
                }
                onAngleChanged: requestPaint()
                onPaint: {
                    var ctx = getContext("2d")
                    ctx.reset()
                    var cx = width / 2, cy = height / 2
                    var r = Math.min(width, height) * 0.38
                    ctx.lineWidth = Math.max(2, width * 0.12)
                    ctx.strokeStyle = "rgba(255,255,255,0.16)"
                    ctx.beginPath()
                    ctx.arc(cx, cy, r, 0, Math.PI * 2)
                    ctx.stroke()

                    var rad = angle * Math.PI / 180.0
                    ctx.strokeStyle = Qt.color(Theme.accent).toString()
                    ctx.lineCap = "round"
                    ctx.beginPath()
                    ctx.arc(cx, cy, r, rad, rad + Math.PI * 1.15)
                    ctx.stroke()
                }
            }

            Text {
                anchors.verticalCenter: parent.verticalCenter
                text: launchOv.statusText || "Launching…"
                color: Theme.accent
                font.family: Theme.fontFamily
                font.pixelSize: Math.round(16 * launchOv.uiScale)
                font.weight: Font.DemiBold
            }
        }

        // Return to Launcher / Force Stop buttons
        Row {
            anchors.horizontalCenter: parent.horizontalCenter
            spacing: Math.round(14 * launchOv.uiScale)

            Rectangle {
                width: Math.round(196 * launchOv.uiScale)
                height: Math.round(44 * launchOv.uiScale)
                radius: Math.round(12 * launchOv.uiScale)
                color: Theme.glass
                border.width: launchOv.focusedBtn === 0 ? 2 : 1
                border.color: launchOv.focusedBtn === 0 ? Theme.accent : Theme.glassBorder

                Text {
                    anchors.centerIn: parent
                    text: "Return to Launcher"
                    color: Theme.fg
                    font.family: Theme.fontFamily
                    font.pixelSize: Math.round(14 * launchOv.uiScale)
                    font.weight: Font.DemiBold
                }

                MouseArea {
                    anchors.fill: parent
                    hoverEnabled: true
                    cursorShape: Qt.PointingHandCursor
                    onEntered: launchOv.focusedBtn = 0
                    onClicked: launchOv.returnRequested()
                }
            }

            Rectangle {
                width: Math.round(150 * launchOv.uiScale)
                height: Math.round(44 * launchOv.uiScale)
                radius: Math.round(12 * launchOv.uiScale)
                color: Qt.rgba(239/255, 68/255, 68/255, launchOv.focusedBtn === 1 ? 0.34 : 0.16)
                border.width: launchOv.focusedBtn === 1 ? 2 : 1
                border.color: launchOv.focusedBtn === 1 ? "#f87171" : Qt.rgba(248/255, 113/255, 113/255, 0.45)

                Text {
                    anchors.centerIn: parent
                    text: "Force Stop"
                    color: "#fecaca"
                    font.family: Theme.fontFamily
                    font.pixelSize: Math.round(14 * launchOv.uiScale)
                    font.weight: Font.Bold
                }

                MouseArea {
                    anchors.fill: parent
                    hoverEnabled: true
                    cursorShape: Qt.PointingHandCursor
                    onEntered: launchOv.focusedBtn = 1
                    onClicked: launchOv.forceStopRequested()
                }
            }
        }
    }
}
