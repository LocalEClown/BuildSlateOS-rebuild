import QtQuick
import "../tokens"

// Game / App Poster Card matching screenshot v0.5.8__1__ (Balatro carousel).
// Clean 2:3 poster artwork, cyan glow halo on focused card, subtle playtime line ONLY
// (no redundant text title below art cards!).
Item {
    id: root
    property var itemData: ({})
    property bool focused: false
    property int cardWidth: 196
    property int cardHeight: 294

    signal activated()
    signal hovered()

    width: cardWidth
    height: cardHeight + 30
    z: focused ? 20 : 1

    opacity: focused ? 1.0 : 0.62
    scale: focused ? 1.09 : 0.94

    Behavior on scale { NumberAnimation { duration: 210; easing.type: Easing.OutCubic } }
    Behavior on opacity { NumberAnimation { duration: 190 } }

    // Layered soft cyan halo matching Balatro's neon border glow in screenshot
    Rectangle {
        visible: root.focused
        anchors.fill: frameRect
        anchors.margins: -12
        radius: Theme.cardRadius + 10
        color: "transparent"
        border.width: 5
        border.color: Qt.rgba(Theme.accent.r, Theme.accent.g, Theme.accent.b, 0.11)
    }
    Rectangle {
        visible: root.focused
        anchors.fill: frameRect
        anchors.margins: -6
        radius: Theme.cardRadius + 6
        color: "transparent"
        border.width: 4
        border.color: Qt.rgba(Theme.accent.r, Theme.accent.g, Theme.accent.b, 0.28)
    }

    Rectangle {
        id: frameRect
        width: root.cardWidth
        height: root.cardHeight
        radius: Theme.cardRadius
        clip: true
        border.width: root.focused ? 3 : 1
        border.color: root.focused ? Theme.accent : Qt.rgba(1, 1, 1, 0.10)

        gradient: Gradient {
            GradientStop { position: 0.0; color: root.itemData.color || "#283655" }
            GradientStop { position: 1.0; color: "#0b0e16" }
        }

        // Initial monogram fallback only when art is missing or still loading
        Text {
            anchors.centerIn: parent
            anchors.verticalCenterOffset: -12
            visible: coverImg.status !== Image.Ready
            text: root.itemData.initial || "?"
            color: Qt.rgba(1, 1, 1, 0.28)
            font.family: Theme.fontMain
            font.pixelSize: 72
            font.weight: Font.ExtraBold
        }

        // Real cover art fetched from launcher.py backend (/art/* or URL)
        Image {
            id: coverImg
            anchors.fill: parent
            source: root.itemData.gridUrl || ""
            fillMode: Image.PreserveAspectCrop
            asynchronous: true
            cache: true
            smooth: true
            opacity: status === Image.Ready ? 1.0 : 0.0
            Behavior on opacity { NumberAnimation { duration: 240 } }
        }

        // Bottom scrim only when there is no artwork (keeps real cover art clean)
        Rectangle {
            visible: coverImg.status !== Image.Ready
            anchors.left: parent.left
            anchors.right: parent.right
            anchors.bottom: parent.bottom
            height: parent.height * 0.55
            gradient: Gradient {
                GradientStop { position: 0.0; color: "transparent" }
                GradientStop { position: 1.0; color: Qt.rgba(0, 0, 0, 0.78) }
            }
        }

        // Small dark translucent source badge top-left ("STEAM", "GOG", etc.)
        Rectangle {
            visible: Boolean(root.itemData.source)
            anchors.top: parent.top
            anchors.left: parent.left
            anchors.margins: 10
            implicitWidth: badgeText.implicitWidth + 16
            implicitHeight: 22
            radius: 6
            color: Qt.rgba(12 / 255, 16 / 255, 24 / 255, 0.76)
            border.width: 1
            border.color: Qt.rgba(1, 1, 1, 0.14)

            Text {
                id: badgeText
                anchors.centerIn: parent
                text: String(root.itemData.source || "").toUpperCase()
                color: (root.itemData.type === "app") ? Theme.accent : "#f2f4f8"
                font.family: Theme.fontMain
                font.pixelSize: 10
                font.weight: Font.Bold
                font.letterSpacing: 0.8
            }
        }

        // Running dot / favorite star top-right
        Row {
            anchors.top: parent.top
            anchors.right: parent.right
            anchors.margins: 9
            spacing: 5

            Rectangle {
                visible: Boolean(root.itemData.running)
                width: 10
                height: 10
                radius: 5
                color: Theme.statusPass
                border.width: 1
                border.color: "#090c12"
            }
            Text {
                visible: Boolean(root.itemData.favorite)
                text: "★"
                color: "#fbbf24"
                font.pixelSize: 14
            }
        }

        // Fallback title inside card only when art is missing
        Text {
            visible: coverImg.status !== Image.Ready
            anchors.left: parent.left
            anchors.right: parent.right
            anchors.bottom: parent.bottom
            anchors.margins: 12
            text: root.itemData.title || ""
            color: "#ffffff"
            font.family: Theme.fontMain
            font.pixelSize: 15
            font.weight: Font.Bold
            wrapMode: Text.WordWrap
            maximumLineCount: 2
            elide: Text.ElideRight
        }
    }

    // Subtle playtime line ONLY beneath art cards (matches "11h played" under Ballionaire)
    Text {
        visible: Boolean(root.itemData.playtimeShort)
        anchors.top: frameRect.bottom
        anchors.topMargin: 10
        anchors.horizontalCenter: parent.horizontalCenter
        text: root.itemData.playtimeShort || ""
        color: Theme.fg2
        font.family: Theme.fontMain
        font.pixelSize: 12.5
        font.weight: Font.Medium
        opacity: root.focused ? 0.92 : 0.72
    }

    MouseArea {
        anchors.fill: parent
        hoverEnabled: true
        onEntered: root.hovered()
        onClicked: root.activated()
    }
}
