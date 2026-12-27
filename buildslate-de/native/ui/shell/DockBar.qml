import QtQuick
import tokens 1.0

// Exact 1:1 port of #dock, .dk, .sep, .dk.tool-store, .dk.tool-add-app, .dk.gear, .dk .lb in styles.css
Item {
    id: dockRoot
    property var dockItems: []
    property var dockStorefronts: []
    property bool focusActive: false
    property int focusedIndex: 0
    property real uiScale: 1.0

    signal launchItem(string itemId)
    signal activateStorefront(string storeId)
    signal refreshLibraryClicked()
    signal openSettingsClicked()

    readonly property int circleSize: Math.round(68 * uiScale)
    readonly property int itemGap: Math.round(18 * uiScale)
    readonly property int padV: Math.round(18 * uiScale)
    readonly property int padH: Math.round(28 * uiScale)

    // Canonical order: [pinned apps...] | [enabled storefronts...] [Add/Refresh] [Settings]
    readonly property int pinnedCount: dockItems ? dockItems.length : 0
    readonly property int storeCount: dockStorefronts ? dockStorefronts.length : 0
    readonly property int totalCount: pinnedCount + storeCount + 2

    function _hexNoHash(col, fallbackHex) {
        var s = String(col || fallbackHex || "6ee7ff").replace("#", "").trim()
        if (s.length === 8) s = s.slice(2) // strip Qt #AARRGGBB alpha prefix
        return (s.length === 6) ? s.toLowerCase() : fallbackHex
    }
    function dockSvgUrl(iconName) {
        return "image://art/dock/" + String(iconName || "steam") + "/"
            + _hexNoHash(Theme.accent, "6ee7ff") + "/"
            + _hexNoHash(Theme.accent2, "a855f7")
    }

    implicitWidth: dockContainer.width
    implicitHeight: dockContainer.height

    // Outer ambient shadow under dock pill (0 24px 60px rgba(0,0,0,0.68))
    Rectangle {
        anchors.fill: dockContainer
        anchors.topMargin: Math.round(10 * dockRoot.uiScale)
        anchors.bottomMargin: -Math.round(14 * dockRoot.uiScale)
        anchors.leftMargin: -Math.round(6 * dockRoot.uiScale)
        anchors.rightMargin: -Math.round(6 * dockRoot.uiScale)
        radius: dockContainer.radius + Math.round(6 * dockRoot.uiScale)
        color: Qt.rgba(0, 0, 0, Theme.isLight ? 0.14 : 0.42)
        scale: dockContainer.scale
        transform: Translate { y: dockRoot.focusActive ? -Math.round(8 * dockRoot.uiScale) : 0 }
    }

    Rectangle {
        id: dockContainer
        anchors.centerIn: parent
        width: dockRow.implicitWidth + dockRoot.padH * 2
        height: dockRoot.circleSize + dockRoot.padV * 2
        radius: Math.round(36 * dockRoot.uiScale)
        color: Theme.dockBg
        border.width: 1
        border.color: Theme.dockBorder
        scale: dockRoot.focusActive ? 1.06 : 1.0

        transform: Translate {
            y: dockRoot.focusActive ? -Math.round(8 * dockRoot.uiScale) : 0
            Behavior on y { NumberAnimation { duration: 280; easing.type: Easing.OutCubic } }
        }
        Behavior on scale { NumberAnimation { duration: 280; easing.type: Easing.OutCubic } }

        Row {
            id: dockRow
            anchors.centerIn: parent
            spacing: dockRoot.itemGap

            // 1. Pinned app circles (100% circular via image://art/circle/...)
            Repeater {
                model: dockRoot.dockItems
                delegate: Item {
                    id: appWrap
                    required property var modelData
                    required property int index

                    readonly property bool isFocused: dockRoot.focusActive && dockRoot.focusedIndex === index
                    width: dockRoot.circleSize
                    height: dockRoot.circleSize
                    z: isFocused ? 20 : 1

                    Item {
                        id: appCircleHost
                        anchors.fill: parent
                        scale: appWrap.isFocused ? 1.22 : 1.0

                        transform: Translate {
                            y: appWrap.isFocused ? -Math.round(12 * dockRoot.uiScale) : 0
                            Behavior on y { NumberAnimation { duration: 180; easing.type: Easing.OutCubic } }
                        }
                        Behavior on scale { NumberAnimation { duration: 180; easing.type: Easing.OutCubic } }

                        // Double focus ring: 0 0 0 3px #080d1a, 0 0 0 6px var(--accent) + glow
                        Rectangle {
                            visible: appWrap.isFocused
                            anchors.fill: parent
                            anchors.margins: -Math.round(10 * dockRoot.uiScale)
                            radius: height / 2
                            color: Theme.withAlpha(Theme.accent, 0.24)
                        }
                        Rectangle {
                            visible: appWrap.isFocused
                            anchors.fill: parent
                            anchors.margins: -Math.round(6 * dockRoot.uiScale)
                            radius: height / 2
                            color: Theme.accent
                        }
                        Rectangle {
                            visible: appWrap.isFocused
                            anchors.fill: parent
                            anchors.margins: -Math.round(3 * dockRoot.uiScale)
                            radius: height / 2
                            color: Theme.focusGapRing
                        }

                        // Base circle (fallback when art absent)
                        Rectangle {
                            anchors.fill: parent
                            radius: height / 2
                            color: appWrap.modelData.color || Theme.panelSolid
                            border.width: 1
                            border.color: Qt.rgba(1, 1, 1, 0.14)

                            Text {
                                visible: dkImg.status !== Image.Ready
                                anchors.centerIn: parent
                                text: String(appWrap.modelData.initial || "?")
                                color: Theme.fg
                                font.family: Theme.fontFamily
                                font.pixelSize: Math.round(24 * dockRoot.uiScale)
                                font.weight: Font.Bold
                            }
                        }

                        // Pre-masked antialiased circular icon (ZERO square corner bleed!)
                        Image {
                            id: dkImg
                            anchors.fill: parent
                            source: String(appWrap.modelData.dockCircleUrl || appWrap.modelData.gridUrl || "")
                            fillMode: Image.PreserveAspectCrop
                            asynchronous: true
                            smooth: true
                            mipmap: true
                            cache: true
                        }

                        MouseArea {
                            anchors.fill: parent
                            hoverEnabled: true
                            cursorShape: Qt.PointingHandCursor
                            onClicked: dockRoot.launchItem(String(appWrap.modelData.id || ""))
                        }
                    }

                    // Tooltip .dk .lb
                    Rectangle {
                        visible: appWrap.isFocused
                        anchors.bottom: appCircleHost.top
                        anchors.bottomMargin: Math.round(22 * dockRoot.uiScale)
                        anchors.horizontalCenter: parent.horizontalCenter
                        width: Math.round(appTip.implicitWidth + 22 * dockRoot.uiScale)
                        height: Math.round(appTip.implicitHeight + 10 * dockRoot.uiScale)
                        radius: Math.round(8 * dockRoot.uiScale)
                        color: Theme.panel
                        border.width: 1
                        border.color: Theme.glassBorder
                        z: 40

                        Text {
                            id: appTip
                            anchors.centerIn: parent
                            text: String(appWrap.modelData.title || "")
                            color: Theme.fg
                            font.family: Theme.fontFamily
                            font.pixelSize: Math.round(12 * dockRoot.uiScale)
                            font.weight: Font.DemiBold
                        }
                    }
                }
            }

            // 2. Vertical separator .sep (2x42px)
            Rectangle {
                visible: dockRoot.pinnedCount > 0
                anchors.verticalCenter: parent.verticalCenter
                width: Math.max(2, Math.round(2 * dockRoot.uiScale))
                height: Math.round(42 * dockRoot.uiScale)
                radius: 1
                color: Theme.dockSep
            }

            // 3. Enabled storefront circles (.dk.tool-store)
            Repeater {
                model: dockRoot.dockStorefronts
                delegate: Item {
                    id: stWrap
                    required property var modelData
                    required property int index

                    readonly property int absIdx: dockRoot.pinnedCount + index
                    readonly property bool isFocused: dockRoot.focusActive && dockRoot.focusedIndex === absIdx
                    width: dockRoot.circleSize
                    height: dockRoot.circleSize
                    z: isFocused ? 20 : 1

                    Item {
                        id: stCircleHost
                        anchors.fill: parent
                        scale: stWrap.isFocused ? 1.22 : 1.0

                        transform: Translate {
                            y: stWrap.isFocused ? -Math.round(12 * dockRoot.uiScale) : 0
                            Behavior on y { NumberAnimation { duration: 180; easing.type: Easing.OutCubic } }
                        }
                        Behavior on scale { NumberAnimation { duration: 180; easing.type: Easing.OutCubic } }

                        Rectangle {
                            visible: stWrap.isFocused
                            anchors.fill: parent
                            anchors.margins: -Math.round(10 * dockRoot.uiScale)
                            radius: height / 2
                            color: Theme.withAlpha(Theme.accent, 0.24)
                        }
                        Rectangle {
                            visible: stWrap.isFocused
                            anchors.fill: parent
                            anchors.margins: -Math.round(6 * dockRoot.uiScale)
                            radius: height / 2
                            color: Theme.accent
                        }
                        Rectangle {
                            visible: stWrap.isFocused
                            anchors.fill: parent
                            anchors.margins: -Math.round(3 * dockRoot.uiScale)
                            radius: height / 2
                            color: Theme.focusGapRing
                        }

                        Rectangle {
                            anchors.fill: parent
                            radius: height / 2
                            border.width: Math.max(1, Math.round(1.5 * dockRoot.uiScale))
                            border.color: Theme.dockToolBorder
                            gradient: Gradient {
                                GradientStop { position: 0.0; color: Theme.dockToolTop }
                                GradientStop { position: 1.0; color: Theme.dockToolBottom }
                            }

                            Image {
                                id: stSvgImg
                                anchors.centerIn: parent
                                width: Math.round(((String(stWrap.modelData.icon) === "amazon" || String(stWrap.modelData.icon) === "steam" || String(stWrap.modelData.icon) === "steamlink") ? 40 : 34) * dockRoot.uiScale)
                                height: Math.round(((String(stWrap.modelData.icon) === "amazon" || String(stWrap.modelData.icon) === "steam" || String(stWrap.modelData.icon) === "steamlink") ? 40 : 34) * dockRoot.uiScale)
                                sourceSize.width: Math.max(80, width * 2)
                                sourceSize.height: Math.max(80, height * 2)
                                source: dockRoot.dockSvgUrl(String(stWrap.modelData.icon || "steam"))
                                fillMode: Image.PreserveAspectFit
                                smooth: true
                                mipmap: true
                                cache: true
                            }
                            VectorIcon {
                                visible: stSvgImg.status !== Image.Ready
                                anchors.centerIn: parent
                                width: Math.round(((String(stWrap.modelData.icon) === "amazon" || String(stWrap.modelData.icon) === "steam" || String(stWrap.modelData.icon) === "steamlink") ? 40 : 34) * dockRoot.uiScale)
                                height: Math.round(((String(stWrap.modelData.icon) === "amazon" || String(stWrap.modelData.icon) === "steam" || String(stWrap.modelData.icon) === "steamlink") ? 40 : 34) * dockRoot.uiScale)
                                iconName: String(stWrap.modelData.icon || "steam")
                                color: Theme.accent
                            }

                            MouseArea {
                                anchors.fill: parent
                                hoverEnabled: true
                                cursorShape: Qt.PointingHandCursor
                                onClicked: dockRoot.activateStorefront(String(stWrap.modelData.id || ""))
                            }
                        }
                    }

                    Rectangle {
                        visible: stWrap.isFocused
                        anchors.bottom: stCircleHost.top
                        anchors.bottomMargin: Math.round(22 * dockRoot.uiScale)
                        anchors.horizontalCenter: parent.horizontalCenter
                        width: Math.round(stTip.implicitWidth + 22 * dockRoot.uiScale)
                        height: Math.round(stTip.implicitHeight + 10 * dockRoot.uiScale)
                        radius: Math.round(8 * dockRoot.uiScale)
                        color: Theme.panel
                        border.width: 1
                        border.color: Theme.glassBorder
                        z: 40

                        Text {
                            id: stTip
                            anchors.centerIn: parent
                            text: String(stWrap.modelData.label || "")
                            color: Theme.fg
                            font.family: Theme.fontFamily
                            font.pixelSize: Math.round(12 * dockRoot.uiScale)
                            font.weight: Font.DemiBold
                        }
                    }
                }
            }

            // 4. Add / Refresh Library circle (.dk.tool-add-app)
            Item {
                id: addWrap
                readonly property int absIdx: dockRoot.pinnedCount + dockRoot.storeCount
                readonly property bool isFocused: dockRoot.focusActive && dockRoot.focusedIndex === absIdx
                width: dockRoot.circleSize
                height: dockRoot.circleSize
                z: isFocused ? 20 : 1

                Item {
                    id: addCircleHost
                    anchors.fill: parent
                    scale: addWrap.isFocused ? 1.22 : 1.0

                    transform: Translate {
                        y: addWrap.isFocused ? -Math.round(12 * dockRoot.uiScale) : 0
                        Behavior on y { NumberAnimation { duration: 180; easing.type: Easing.OutCubic } }
                    }
                    Behavior on scale { NumberAnimation { duration: 180; easing.type: Easing.OutCubic } }

                    Rectangle {
                        visible: addWrap.isFocused
                        anchors.fill: parent
                        anchors.margins: -Math.round(10 * dockRoot.uiScale)
                        radius: height / 2
                        color: Theme.withAlpha(Theme.accent, 0.24)
                    }
                    Rectangle {
                        visible: addWrap.isFocused
                        anchors.fill: parent
                        anchors.margins: -Math.round(6 * dockRoot.uiScale)
                        radius: height / 2
                        color: Theme.accent
                    }
                    Rectangle {
                        visible: addWrap.isFocused
                        anchors.fill: parent
                        anchors.margins: -Math.round(3 * dockRoot.uiScale)
                        radius: height / 2
                        color: Theme.focusGapRing
                    }

                    Rectangle {
                        anchors.fill: parent
                        radius: height / 2
                        border.width: Math.max(1, Math.round(1.5 * dockRoot.uiScale))
                        border.color: Theme.dockToolBorder
                        gradient: Gradient {
                            GradientStop { position: 0.0; color: Theme.dockToolTop }
                            GradientStop { position: 1.0; color: Theme.dockToolBottom }
                        }

                        Image {
                            id: addSvgImg
                            anchors.centerIn: parent
                            width: Math.round(34 * dockRoot.uiScale)
                            height: Math.round(34 * dockRoot.uiScale)
                            sourceSize.width: Math.max(68, width * 2)
                            sourceSize.height: Math.max(68, height * 2)
                            source: dockRoot.dockSvgUrl("add_app")
                            fillMode: Image.PreserveAspectFit
                            smooth: true
                            mipmap: true
                            cache: true
                        }
                        VectorIcon {
                            visible: addSvgImg.status !== Image.Ready
                            anchors.centerIn: parent
                            width: Math.round(34 * dockRoot.uiScale)
                            height: Math.round(34 * dockRoot.uiScale)
                            iconName: "add_app"
                            color: Theme.accent
                        }

                        MouseArea {
                            anchors.fill: parent
                            hoverEnabled: true
                            cursorShape: Qt.PointingHandCursor
                            onClicked: dockRoot.refreshLibraryClicked()
                        }
                    }
                }

                Rectangle {
                    visible: addWrap.isFocused
                    anchors.bottom: addCircleHost.top
                    anchors.bottomMargin: Math.round(22 * dockRoot.uiScale)
                    anchors.horizontalCenter: parent.horizontalCenter
                    width: Math.round(addTip.implicitWidth + 22 * dockRoot.uiScale)
                    height: Math.round(addTip.implicitHeight + 10 * dockRoot.uiScale)
                    radius: Math.round(8 * dockRoot.uiScale)
                    color: Theme.panel
                    border.width: 1
                    border.color: Theme.glassBorder
                    z: 40

                    Text {
                        id: addTip
                        anchors.centerIn: parent
                        text: "Refresh Library"
                        color: Theme.fg
                        font.family: Theme.fontFamily
                        font.pixelSize: Math.round(12 * dockRoot.uiScale)
                        font.weight: Font.DemiBold
                    }
                }
            }

            // 5. Settings gear circle (.dk.gear)
            Item {
                id: gearWrap
                readonly property int absIdx: dockRoot.pinnedCount + dockRoot.storeCount + 1
                readonly property bool isFocused: dockRoot.focusActive && dockRoot.focusedIndex === absIdx
                width: dockRoot.circleSize
                height: dockRoot.circleSize
                z: isFocused ? 20 : 1

                Item {
                    id: gearCircleHost
                    anchors.fill: parent
                    scale: gearWrap.isFocused ? 1.22 : 1.0

                    transform: Translate {
                        y: gearWrap.isFocused ? -Math.round(12 * dockRoot.uiScale) : 0
                        Behavior on y { NumberAnimation { duration: 180; easing.type: Easing.OutCubic } }
                    }
                    Behavior on scale { NumberAnimation { duration: 180; easing.type: Easing.OutCubic } }

                    Rectangle {
                        visible: gearWrap.isFocused
                        anchors.fill: parent
                        anchors.margins: -Math.round(10 * dockRoot.uiScale)
                        radius: height / 2
                        color: Theme.withAlpha(Theme.accent, 0.24)
                    }
                    Rectangle {
                        visible: gearWrap.isFocused
                        anchors.fill: parent
                        anchors.margins: -Math.round(6 * dockRoot.uiScale)
                        radius: height / 2
                        color: Theme.accent
                    }
                    Rectangle {
                        visible: gearWrap.isFocused
                        anchors.fill: parent
                        anchors.margins: -Math.round(3 * dockRoot.uiScale)
                        radius: height / 2
                        color: Theme.focusGapRing
                    }

                    Rectangle {
                        anchors.fill: parent
                        radius: height / 2
                        border.width: Math.max(1, Math.round(1.5 * dockRoot.uiScale))
                        border.color: Theme.dockToolBorder
                        gradient: Gradient {
                            GradientStop { position: 0.0; color: Theme.dockToolTop }
                            GradientStop { position: 1.0; color: Theme.dockToolBottom }
                        }

                        Image {
                            id: gearSvgImg
                            anchors.centerIn: parent
                            width: Math.round(34 * dockRoot.uiScale)
                            height: Math.round(34 * dockRoot.uiScale)
                            sourceSize.width: Math.max(68, width * 2)
                            sourceSize.height: Math.max(68, height * 2)
                            source: dockRoot.dockSvgUrl("settings")
                            fillMode: Image.PreserveAspectFit
                            smooth: true
                            mipmap: true
                            cache: true
                        }
                        VectorIcon {
                            visible: gearSvgImg.status !== Image.Ready
                            anchors.centerIn: parent
                            width: Math.round(34 * dockRoot.uiScale)
                            height: Math.round(34 * dockRoot.uiScale)
                            iconName: "settings"
                            color: Theme.accent
                        }

                        MouseArea {
                            anchors.fill: parent
                            hoverEnabled: true
                            cursorShape: Qt.PointingHandCursor
                            onClicked: dockRoot.openSettingsClicked()
                        }
                    }
                }

                Rectangle {
                    visible: gearWrap.isFocused
                    anchors.bottom: gearCircleHost.top
                    anchors.bottomMargin: Math.round(22 * dockRoot.uiScale)
                    anchors.horizontalCenter: parent.horizontalCenter
                    width: Math.round(gearTip.implicitWidth + 22 * dockRoot.uiScale)
                    height: Math.round(gearTip.implicitHeight + 10 * dockRoot.uiScale)
                    radius: Math.round(8 * dockRoot.uiScale)
                    color: Theme.panel
                    border.width: 1
                    border.color: Theme.glassBorder
                    z: 40

                    Text {
                        id: gearTip
                        anchors.centerIn: parent
                        text: "Settings"
                        color: Theme.fg
                        font.family: Theme.fontFamily
                        font.pixelSize: Math.round(12 * dockRoot.uiScale)
                        font.weight: Font.DemiBold
                    }
                }
            }
        }
    }
}
