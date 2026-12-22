import QtQuick
import "../tokens"

// Game / App Card matching buildslate-de/styles.css (.tile, .tile-frame, .tile.focus)
Item {
    id: root
    property var itemData: ({})
    property bool focused: false
    property int cardWidth: 166
    property int cardHeight: Theme.cardHeight

    signal activated()
    signal hovered()

    width: cardWidth
    height: cardHeight + 34
    z: focused ? 10 : 1

    opacity: focused ? 1.0 : Theme.unfocusedDim
    scale: focused ? Theme.focusScale : 0.95

    Behavior on scale { NumberAnimation { duration: 190; easing.type: Easing.OutCubic } }
    Behavior on opacity { NumberAnimation { duration: 180 } }

    // Outer subtle cyan glow ring (pure QtQuick, no extra Qt5Compat dependency)
    Rectangle {
        visible: root.focused
        anchors.fill: frameRect
        anchors.margins: -6
        radius: Theme.cardRadius + 5
        color: "transparent"
        border.width: 4
        border.color: Qt.rgba(Theme.accent.r, Theme.accent.g, Theme.accent.b, 0.28)
    }

    // Secondary soft ambient outer aura
    Rectangle {
        visible: root.focused
        anchors.fill: frameRect
        anchors.margins: -11
        radius: Theme.cardRadius + 9
        color: "transparent"
        border.width: 4
        border.color: Qt.rgba(Theme.accent2.r, Theme.accent2.g, Theme.accent2.b, 0.14)
    }

    Rectangle {
        id: frameRect
        width: root.cardWidth
        height: root.cardHeight
        radius: Theme.cardRadius
        clip: true
        border.width: root.focused ? Theme.focusBorderWidth : 1
        border.color: root.focused ? Theme.focusBorderColor : Theme.glassBorder

        gradient: Gradient {
            GradientStop { position: 0.0; color: root.itemData.color || "#283655" }
            GradientStop { position: 1.0; color: "#0b0e16" }
        }

        // Initial monogram shown when cover art is absent or still loading
        Text {
            anchors.centerIn: parent
            anchors.verticalCenterOffset: -10
            visible: coverImg.status !== Image.Ready
            text: root.itemData.initial || "?"
            color: Qt.rgba(1, 1, 1, 0.28)
            font.family: Theme.fontMain
            font.pixelSize: 70
            font.weight: Font.ExtraBold
        }

        // Real cover art from launcher.py backend (/art/* or remote URL)
        Image {
            id: coverImg
            anchors.fill: parent
            source: root.itemData.gridUrl || ""
            fillMode: Image.PreserveAspectCrop
            asynchronous: true
            cache: true
            smooth: true
            opacity: status === Image.Ready ? 1.0 : 0.0
            Behavior on opacity { NumberAnimation { duration: 220 } }
        }

        // Subtle bottom scrim so title & badges stay legible on art-less tiles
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

        // Source / App badge matching .tile .badge
        Rectangle {
            visible: Boolean(root.itemData.source)
            anchors.top: parent.top
            anchors.left: parent.left
            anchors.margins: 10
            implicitWidth: badgeText.implicitWidth + 14
            implicitHeight: 20
            radius: 6
            color: Qt.rgba(9 / 255, 12 / 255, 18 / 255, 0.80)
            border.width: 1
            border.color: Qt.rgba(1, 1, 1, 0.14)

            Text {
                id: badgeText
                anchors.centerIn: parent
                text: String(root.itemData.source || "").toUpperCase()
                color: (root.itemData.type === "app") ? Theme.accent : "#ffffff"
                font.family: Theme.fontMain
                font.pixelSize: 9
                font.weight: Font.Bold
                font.letterSpacing: 0.9
            }
        }

        // Favorite star or Running dot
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
                font.pixelSize: 15
            }
        }

        // Title inside card when there is no cover artwork
        Text {
            visible: coverImg.status !== Image.Ready
            anchors.left: parent.left
            anchors.right: parent.right
            anchors.bottom: parent.bottom
            anchors.margins: 12
            text: root.itemData.title || ""
            color: "#ffffff"
            font.family: Theme.fontMain
            font.pixelSize: 14
            font.weight: Font.Bold
            wrapMode: Text.WordWrap
            maximumLineCount: 2
            elide: Text.ElideRight
        }
    }

    // Crisp caption beneath card matching v0.7.41 card focus feel
    Text {
        anchors.top: frameRect.bottom
        anchors.topMargin: 9
        anchors.left: parent.left
        anchors.right: parent.right
        text: root.itemData.title || ""
        color: root.focused ? Theme.fg : Theme.fg2
        font.family: Theme.fontMain
        font.pixelSize: 13
        font.weight: root.focused ? Font.Bold : Theme.fontWeight
        elide: Text.ElideRight
        maximumLineCount: 1
    }

    MouseArea {
        anchors.fill: parent
        hoverEnabled: true
        onEntered: root.hovered()
        onClicked: root.activated()
    }
}
