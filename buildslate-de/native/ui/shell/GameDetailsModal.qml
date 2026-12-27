import QtQuick
import QtQuick.Layouts
import tokens 1.0

// Exact 1:1 port of .gd-sheet (styles.css lines 1128-1340)
Item {
    id: detailsModal
    property bool open: false
    property var itemData: ({})
    property int focusedBtn: 0 // 0=Play, 1=Favorite, 2=Close
    property real uiScale: 1.0

    signal closeRequested()
    signal playRequested(string itemId)
    signal toggleFavoriteRequested(string itemId)

    function moveFocus(delta) {
        focusedBtn = (focusedBtn + delta + 3) % 3
    }

    function triggerFocused() {
        var iid = String(itemData.id || "")
        if (focusedBtn === 0) playRequested(iid)
        else if (focusedBtn === 1) toggleFavoriteRequested(iid)
        else closeRequested()
    }

    anchors.fill: parent
    visible: open
    z: 92

    Rectangle {
        anchors.fill: parent
        color: Qt.rgba(0, 0, 0, 0.62)
        MouseArea {
            anchors.fill: parent
            onClicked: detailsModal.closeRequested()
        }
    }

    Rectangle {
        id: sheet
        anchors.centerIn: parent
        width: Math.min(Math.round(1160 * detailsModal.uiScale), Math.round(parent.width * 0.92))
        height: Math.min(Math.round(690 * detailsModal.uiScale), Math.round(parent.height * 0.86))
        radius: Math.round(22 * detailsModal.uiScale)
        color: Theme.panelSolid
        border.width: 1
        border.color: Theme.glassBorder
        clip: true

        MouseArea { anchors.fill: parent }

        ColumnLayout {
            anchors.fill: parent
            spacing: 0

            // .gd-hero
            Item {
                Layout.fillWidth: true
                Layout.fillHeight: true
                Layout.minimumHeight: Math.round(320 * detailsModal.uiScale)
                clip: true

                Rectangle {
                    anchors.fill: parent
                    color: Theme.mixColor(detailsModal.itemData.color || "#334155", Theme.panelSolid, 0.45, 1.0)
                }

                Image {
                    anchors.fill: parent
                    source: String(detailsModal.itemData.heroUrl || detailsModal.itemData.gridUrl || "")
                    fillMode: Image.PreserveAspectCrop
                    asynchronous: true
                    smooth: true
                }

                // .gd-hero-scrim (vertical + horizontal fade into Theme.panelSolid)
                Rectangle {
                    anchors.fill: parent
                    gradient: Gradient {
                        GradientStop { position: 0.0; color: Theme.isLight ? Qt.rgba(248/255, 249/255, 252/255, 0.18) : Qt.rgba(8/255, 10/255, 16/255, 0.25) }
                        GradientStop { position: 0.55; color: Theme.isLight ? Qt.rgba(248/255, 249/255, 252/255, 0.62) : Qt.rgba(8/255, 10/255, 16/255, 0.55) }
                        GradientStop { position: 1.0; color: Theme.panelSolid }
                    }
                }
                Rectangle {
                    anchors.fill: parent
                    gradient: Gradient {
                        orientation: Gradient.Horizontal
                        GradientStop { position: 0.0; color: Theme.isLight ? Qt.rgba(248/255, 249/255, 252/255, 0.88) : Qt.rgba(8/255, 10/255, 16/255, 0.86) }
                        GradientStop { position: 0.52; color: Theme.isLight ? Qt.rgba(248/255, 249/255, 252/255, 0.45) : Qt.rgba(8/255, 10/255, 16/255, 0.45) }
                        GradientStop { position: 1.0; color: Qt.rgba(8/255, 10/255, 16/255, 0.12) }
                    }
                }

                ColumnLayout {
                    anchors.fill: parent
                    anchors.leftMargin: Math.round(32 * detailsModal.uiScale)
                    anchors.rightMargin: Math.round(32 * detailsModal.uiScale)
                    anchors.topMargin: Math.round(26 * detailsModal.uiScale)
                    anchors.bottomMargin: Math.round(24 * detailsModal.uiScale)
                    spacing: Math.round(16 * detailsModal.uiScale)

                    // .gd-hero-top
                    RowLayout {
                        Layout.fillWidth: true
                        spacing: Math.round(16 * detailsModal.uiScale)

                        Item {
                            Layout.fillWidth: true
                            Layout.preferredHeight: Math.round(86 * detailsModal.uiScale)

                            Image {
                                id: gdLogo
                                anchors.left: parent.left
                                anchors.verticalCenter: parent.verticalCenter
                                width: Math.min(parent.width, Math.round(340 * detailsModal.uiScale))
                                height: Math.round(84 * detailsModal.uiScale)
                                source: String(detailsModal.itemData.logoUrl || "")
                                fillMode: Image.PreserveAspectFit
                                horizontalAlignment: Image.AlignLeft
                                asynchronous: true
                                smooth: true
                            }

                            Text {
                                visible: gdLogo.status !== Image.Ready
                                anchors.left: parent.left
                                anchors.right: parent.right
                                anchors.verticalCenter: parent.verticalCenter
                                text: String(detailsModal.itemData.title || "")
                                color: Theme.fg
                                font.family: Theme.fontFamily
                                font.pixelSize: Math.round(38 * detailsModal.uiScale)
                                font.weight: Font.ExtraBold
                                font.letterSpacing: -0.95
                                elide: Text.ElideRight
                            }
                        }

                        // .gd-source-tag
                        Rectangle {
                            Layout.preferredWidth: Math.round(srcLbl.implicitWidth + 28 * detailsModal.uiScale)
                            Layout.preferredHeight: Math.round(32 * detailsModal.uiScale)
                            radius: height / 2
                            color: Theme.isLight ? Qt.rgba(1, 1, 1, 0.82) : Qt.rgba(16/255, 20/255, 30/255, 0.88)
                            border.width: 1
                            border.color: Theme.isLight ? Qt.rgba(15/255, 23/255, 42/255, 0.14) : Qt.rgba(1, 1, 1, 0.16)

                            Text {
                                id: srcLbl
                                anchors.centerIn: parent
                                text: String(detailsModal.itemData.source || "Game")
                                color: Theme.isLight ? "#0f172a" : "#f8fafc"
                                font.family: Theme.fontFamily
                                font.pixelSize: Math.round(13 * detailsModal.uiScale)
                                font.weight: Font.DemiBold
                            }
                        }
                    }

                    Item { Layout.fillHeight: true }

                    // .gd-overview-meta
                    ColumnLayout {
                        Layout.fillWidth: true
                        Layout.maximumWidth: Math.round(700 * detailsModal.uiScale)
                        spacing: Math.round(8 * detailsModal.uiScale)

                        Text {
                            text: {
                                var parts = []
                                if (detailsModal.itemData.running) parts.push("RUNNING NOW")
                                if (detailsModal.itemData.playtime) parts.push(String(detailsModal.itemData.playtime) + " played")
                                else parts.push("Ready to play")
                                if (detailsModal.itemData.favorite) parts.push("★ Favorite")
                                return parts.join("   •   ")
                            }
                            color: Theme.accent
                            font.family: Theme.fontFamily
                            font.pixelSize: Math.round(14 * detailsModal.uiScale)
                            font.weight: Font.DemiBold
                        }

                        Text {
                            Layout.fillWidth: true
                            text: String(detailsModal.itemData.description || "Launch directly from BuildSlateDE with full controller support.")
                            color: Theme.fg
                            font.family: Theme.fontFamily
                            font.pixelSize: Math.round(15 * detailsModal.uiScale)
                            font.weight: Font.Medium
                            lineHeight: 1.45
                            wrapMode: Text.WordWrap
                            maximumLineCount: 4
                            elide: Text.ElideRight
                        }
                    }
                }
            }

            // .gd-content bottom action bar
            Rectangle {
                Layout.fillWidth: true
                Layout.preferredHeight: Math.round(92 * detailsModal.uiScale)
                color: Theme.panelSolid

                Rectangle {
                    anchors.top: parent.top
                    anchors.left: parent.left
                    anchors.right: parent.right
                    height: 1
                    color: Theme.glassBorder
                }

                RowLayout {
                    anchors.fill: parent
                    anchors.leftMargin: Math.round(32 * detailsModal.uiScale)
                    anchors.rightMargin: Math.round(32 * detailsModal.uiScale)
                    spacing: Math.round(14 * detailsModal.uiScale)

                    // Primary Play / Resume button
                    Rectangle {
                        Layout.preferredWidth: Math.round(210 * detailsModal.uiScale)
                        Layout.preferredHeight: Math.round(50 * detailsModal.uiScale)
                        radius: Math.round(14 * detailsModal.uiScale)
                        border.width: detailsModal.focusedBtn === 0 ? 3 : 0
                        border.color: Theme.fg
                        gradient: Gradient {
                            orientation: Gradient.Horizontal
                            GradientStop { position: 0.0; color: Theme.accent }
                            GradientStop { position: 1.0; color: Theme.accent2 }
                        }

                        Text {
                            anchors.centerIn: parent
                            text: detailsModal.itemData.running ? "Resume" : "Play"
                            color: Theme.accentText
                            font.family: Theme.fontFamily
                            font.pixelSize: Math.round(16 * detailsModal.uiScale)
                            font.weight: Font.Bold
                        }

                        MouseArea {
                            anchors.fill: parent
                            hoverEnabled: true
                            cursorShape: Qt.PointingHandCursor
                            onEntered: detailsModal.focusedBtn = 0
                            onClicked: detailsModal.playRequested(String(detailsModal.itemData.id || ""))
                        }
                    }

                    // Favorite Toggle
                    Rectangle {
                        Layout.preferredWidth: Math.round(164 * detailsModal.uiScale)
                        Layout.preferredHeight: Math.round(50 * detailsModal.uiScale)
                        radius: Math.round(14 * detailsModal.uiScale)
                        color: Theme.glass
                        border.width: detailsModal.focusedBtn === 1 ? 2 : 1
                        border.color: detailsModal.focusedBtn === 1 ? Theme.focusKeyRing : Theme.glassBorder

                        Text {
                            anchors.centerIn: parent
                            text: detailsModal.itemData.favorite ? "★ Favorited" : "☆ Favorite"
                            color: detailsModal.itemData.favorite ? Theme.starGold : Theme.fg
                            font.family: Theme.fontFamily
                            font.pixelSize: Math.round(14 * detailsModal.uiScale)
                            font.weight: Font.DemiBold
                        }

                        MouseArea {
                            anchors.fill: parent
                            hoverEnabled: true
                            cursorShape: Qt.PointingHandCursor
                            onEntered: detailsModal.focusedBtn = 1
                            onClicked: detailsModal.toggleFavoriteRequested(String(detailsModal.itemData.id || ""))
                        }
                    }

                    Item { Layout.fillWidth: true }

                    // Close (B)
                    Rectangle {
                        Layout.preferredWidth: Math.round(120 * detailsModal.uiScale)
                        Layout.preferredHeight: Math.round(50 * detailsModal.uiScale)
                        radius: Math.round(14 * detailsModal.uiScale)
                        color: Theme.glass
                        border.width: detailsModal.focusedBtn === 2 ? 2 : 1
                        border.color: detailsModal.focusedBtn === 2 ? Theme.focusKeyRing : Theme.glassBorder

                        Text {
                            anchors.centerIn: parent
                            text: "Close (B)"
                            color: Theme.fg
                            font.family: Theme.fontFamily
                            font.pixelSize: Math.round(14 * detailsModal.uiScale)
                            font.weight: Font.DemiBold
                        }

                        MouseArea {
                            anchors.fill: parent
                            hoverEnabled: true
                            cursorShape: Qt.PointingHandCursor
                            onEntered: detailsModal.focusedBtn = 2
                            onClicked: detailsModal.closeRequested()
                        }
                    }
                }
            }
        }
    }
}
