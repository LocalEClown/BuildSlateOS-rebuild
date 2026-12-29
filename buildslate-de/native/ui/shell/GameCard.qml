import QtQuick
import tokens 1.0

// Exact 1:1 port of .tile, .tile.focus, .badge, .star, .tile-playtime in styles.css
// Centered hero focus: focused card is bigger (Theme.focusScale) with soft multi-ring cyan/purple glow;
// unfocused neighbor cards are smaller and noticeably dimmer so the centered card pops dramatically.
Item {
    id: card
    property var itemData: ({})
    property bool focused: false
    property int distanceFromFocus: 0
    property real uiScale: 1.0
    property real xShift: 0.0

    signal clicked()
    signal doubleClicked()

    readonly property int cardH: Math.round(Theme.cardHeight * uiScale)
    readonly property int cardW: Math.round(cardH * 2 / 3)
    readonly property int cornerR: Math.round(Theme.cardRadius * uiScale)
    readonly property int borderW: Math.max(2, Math.round(Theme.focusBorderWidth * uiScale))
    readonly property int glowSpread: Math.max(18, Math.round(Theme.focusGlow * uiScale))
    readonly property int playtimeAreaH: Theme.playtimeOnCards ? Math.round(34 * uiScale) : 0

    // Distance-aware subtle scale & opacity taper so centered focused card dominates cleanly
    readonly property real targetScale: {
        if (card.focused) return Math.max(1.12, Theme.focusScale)
        if (Math.abs(card.distanceFromFocus) <= 1) return 0.88
        return 0.83
    }
    readonly property real targetOpacity: {
        if (card.focused) return 1.0
        var baseDim = Math.max(0.32, Math.min(0.62, Theme.unfocusedDim * 0.84))
        if (Math.abs(card.distanceFromFocus) >= 2) return Math.max(0.28, baseDim * 0.78)
        return baseDim
    }

    width: cardW
    height: cardH + playtimeAreaH
    z: focused ? 25 : Math.max(1, 12 - Math.abs(distanceFromFocus))

    Item {
        id: visualBox
        width: card.cardW
        height: card.cardH
        anchors.top: parent.top
        anchors.horizontalCenter: parent.horizontalCenter
        scale: card.targetScale
        opacity: card.targetOpacity

        transform: Translate {
            x: card.xShift
            Behavior on x { NumberAnimation { duration: 240; easing.type: Easing.OutCubic } }
        }

        Behavior on scale { NumberAnimation { duration: 230; easing.type: Easing.OutCubic } }
        Behavior on opacity { NumberAnimation { duration: 210; easing.type: Easing.OutCubic } }

        // Seamless multi-layer inward Droste / ripple glow halo around the selected card.
        // 5 concentric rounded shapes cycle continuously from outer purple edge into the inner cyan border.
        Item {
            id: haloStack
            anchors.fill: parent
            visible: card.focused

            property real phase: 0.0
            readonly property int ringCount: 5
            readonly property real maxSpread: Math.max(22, card.glowSpread * 1.12)

            NumberAnimation on phase {
                running: card.focused && card.visible
                from: 0.0
                to: 1.0
                duration: 3800
                loops: Animation.Infinite
            }

            onVisibleChanged: {
                if (!visible) phase = 0.0
            }

            // Soft static ambient wash so the aura never blinks dark between ripple waves
            Rectangle {
                visible: card.glowSpread > 0
                anchors.fill: parent
                anchors.margins: -Math.round(card.glowSpread * 0.72)
                radius: card.cornerR + Math.round(card.glowSpread * 0.56)
                color: Theme.withAlpha(Theme.accent2, 0.09)
            }

            // Deep grounded drop shadow underneath the glowing card
            Rectangle {
                anchors.fill: parent
                anchors.topMargin: Math.round(16 * card.uiScale)
                anchors.bottomMargin: -Math.round(22 * card.uiScale)
                anchors.leftMargin: -Math.round(6 * card.uiScale)
                anchors.rightMargin: -Math.round(6 * card.uiScale)
                radius: card.cornerR + Math.round(8 * card.uiScale)
                color: Qt.rgba(0, 0, 0, 0.48)
            }

            // 5 independent nested shapes seamlessly zooming inward into each other (Droste ripple)
            Repeater {
                model: haloStack.ringCount
                delegate: Rectangle {
                    required property int index
                    // Staggered continuous inward progress: 0 = outermost spawn, 1 = melts into card border
                    readonly property real t: (haloStack.phase + index / haloStack.ringCount) % 1.0
                    // Slightly accelerated inward pull gives realistic tunnel/Droste perspective
                    readonly property real easedT: Math.pow(t, 0.85)
                    readonly property real spread: haloStack.maxSpread * (1.0 - easedT)
                    // Smooth fade in at outer edge (0 -> 1) and clean dissolve into border (1 -> 0)
                    readonly property real envelope: Math.sin(t * Math.PI)
                    readonly property real innerBoost: 0.72 + 0.28 * easedT
                    // Morph color seamlessly from outer accent2 (purple) -> cardGlowColor -> inner focusBorderColor (cyan)
                    readonly property color layerColor: t < 0.5
                        ? Theme.mixColor(Theme.cardGlowColor, Theme.accent2, t * 2.0, 1.0)
                        : Theme.mixColor(Theme.focusBorderColor, Theme.cardGlowColor, (t - 0.5) * 2.0, 1.0)

                    visible: card.glowSpread > 0
                    anchors.fill: parent
                    anchors.margins: -Math.round(spread)
                    radius: card.cornerR + Math.round(spread * 0.78)
                    color: Theme.withAlpha(layerColor, 0.13 * envelope * innerBoost)
                    border.width: Math.max(1, Math.round((1.2 + 1.1 * easedT) * card.uiScale))
                    border.color: Theme.withAlpha(layerColor, 0.58 * envelope * innerBoost)
                }
            }
        }

        // Card art frame (antialiased rounded art via image://art/round/<r>/... -> ZERO square bleed!)
        Rectangle {
            id: frameRect
            anchors.fill: parent
            radius: card.cornerR
            color: card.itemData.color || Theme.panelSolid

            // Fallback poster gradient when artwork is missing
            Rectangle {
                anchors.fill: parent
                radius: card.cornerR
                visible: coverImg.status !== Image.Ready
                gradient: Gradient {
                    GradientStop { position: 0.0; color: Theme.mixColor(card.itemData.color || "#334155", "#0b1120", 0.72, 1.0) }
                    GradientStop { position: 1.0; color: Theme.panelSolid }
                }

                Column {
                    anchors.centerIn: parent
                    width: parent.width - Math.round(28 * card.uiScale)
                    spacing: Math.round(10 * card.uiScale)

                    Text {
                        anchors.horizontalCenter: parent.horizontalCenter
                        text: String(card.itemData.initial || "?")
                        color: Theme.fg
                        font.family: Theme.fontFamily
                        font.pixelSize: Math.round(52 * card.uiScale)
                        font.weight: Font.Bold
                        opacity: 0.85
                    }

                    Text {
                        width: parent.width
                        horizontalAlignment: Text.AlignHCenter
                        text: String(card.itemData.title || "")
                        color: Theme.fg
                        font.family: Theme.fontFamily
                        font.pixelSize: Math.round(14 * card.uiScale)
                        font.weight: Font.DemiBold
                        wrapMode: Text.WordWrap
                        maximumLineCount: 3
                        elide: Text.ElideRight
                    }
                }
            }

            // Cover artwork (pre-masked to exact cornerR by ArtImageProvider)
            Image {
                id: coverImg
                anchors.fill: parent
                source: String(card.itemData.gridRoundedUrl || card.itemData.gridUrl || "")
                fillMode: Image.PreserveAspectCrop
                asynchronous: true
                smooth: true
                mipmap: true
                cache: true
            }

            // Subtle dark veil on unfocused cards so the focused center card stands out sharply
            Rectangle {
                anchors.fill: parent
                radius: card.cornerR
                color: Theme.isLight ? Qt.rgba(15/255, 23/255, 42/255, 0.14) : Qt.rgba(4/255, 6/255, 14/255, 0.34)
                opacity: card.focused ? 0.0 : 1.0
                Behavior on opacity { NumberAnimation { duration: 200; easing.type: Easing.OutCubic } }
            }

            // Running indicator pill (bottom-center inside frame when active)
            Rectangle {
                visible: Boolean(card.itemData.running)
                anchors.bottom: parent.bottom
                anchors.bottomMargin: Math.round(10 * card.uiScale)
                anchors.horizontalCenter: parent.horizontalCenter
                width: Math.round(runLbl.implicitWidth + 18 * card.uiScale)
                height: Math.round(22 * card.uiScale)
                radius: height / 2
                color: Qt.rgba(9/255, 12/255, 18/255, 0.86)
                border.width: 1
                border.color: Theme.ok

                Text {
                    id: runLbl
                    anchors.centerIn: parent
                    text: "RUNNING"
                    color: Theme.ok
                    font.family: Theme.fontFamily
                    font.pixelSize: Math.round(10 * card.uiScale)
                    font.weight: Font.Bold
                    font.letterSpacing: 1.0
                }
            }

            // .badge (top: 10px, left: 10px, padding: 3px 8px, radius: 6, 10px bold uppercase)
            Rectangle {
                visible: Boolean(card.itemData.source)
                anchors.top: parent.top
                anchors.topMargin: Math.round(10 * card.uiScale)
                anchors.left: parent.left
                anchors.leftMargin: Math.round(10 * card.uiScale)
                width: Math.round(badgeText.implicitWidth + 16 * card.uiScale)
                height: Math.round(badgeText.implicitHeight + 6 * card.uiScale)
                radius: Math.round(6 * card.uiScale)
                color: Qt.rgba(9/255, 12/255, 18/255, 0.78)
                border.width: 1
                border.color: Qt.rgba(1, 1, 1, 0.14)

                Text {
                    id: badgeText
                    anchors.centerIn: parent
                    text: String(card.itemData.source || "").toUpperCase()
                    color: String(card.itemData.type || "") === "app" ? Theme.accent : "#ffffff"
                    font.family: Theme.fontFamily
                    font.pixelSize: Math.round(10 * card.uiScale)
                    font.weight: Font.Bold
                    font.letterSpacing: 1.2
                }
            }

            // .star (top: 8px, right: 10px, 15px gold #fbbf24)
            Text {
                visible: Boolean(card.itemData.favorite)
                anchors.top: parent.top
                anchors.topMargin: Math.round(8 * card.uiScale)
                anchors.right: parent.right
                anchors.rightMargin: Math.round(10 * card.uiScale)
                text: "★"
                color: Theme.starGold
                font.pixelSize: Math.round(15 * card.uiScale)
            }
        }

        // Crisp OUTSIDE focus border ring (does not clip inside cover art)
        Rectangle {
            visible: card.focused
            anchors.fill: frameRect
            anchors.margins: -card.borderW
            radius: card.cornerR + card.borderW
            color: "transparent"
            border.width: card.borderW
            border.color: Theme.focusBorderColor
        }

        MouseArea {
            anchors.fill: parent
            hoverEnabled: true
            cursorShape: Qt.PointingHandCursor
            onClicked: card.clicked()
            onDoubleClicked: card.doubleClicked()
        }
    }

    // .tile-playtime (bottom: -28px, 13px semibold, rgba(203,213,225,0.72) -> 0.88 focused)
    Text {
        visible: Theme.playtimeOnCards && String(card.itemData.playtimeShort || "").length > 0
        anchors.top: visualBox.bottom
        anchors.topMargin: Math.round((card.focused ? 28 : 8) * card.uiScale)
        anchors.horizontalCenter: parent.horizontalCenter
        width: card.cardW + Math.round(24 * card.uiScale)
        horizontalAlignment: Text.AlignHCenter
        text: String(card.itemData.playtimeShort || "")
        color: card.focused
               ? (Theme.isLight ? Qt.rgba(15/255, 23/255, 42/255, 0.92) : Qt.rgba(226/255, 232/255, 240/255, 0.92))
               : (Theme.isLight ? Qt.rgba(51/255, 65/255, 85/255, 0.56) : Qt.rgba(203/255, 213/255, 225/255, 0.54))
        font.family: Theme.fontFamily
        font.pixelSize: Math.round(13 * card.uiScale)
        font.weight: card.focused ? Font.Bold : Font.DemiBold
        elide: Text.ElideRight

        Behavior on anchors.topMargin { NumberAnimation { duration: 200; easing.type: Easing.OutCubic } }
    }
}
