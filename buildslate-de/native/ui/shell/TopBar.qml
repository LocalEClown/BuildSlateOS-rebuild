import QtQuick
import QtQuick.Layouts
import tokens 1.0

// Exact 1:1 port of #top, #filters, .chip, #top-right, #clock-widget, #status-icons, #settings-btn, #power-btn
Item {
    id: root
    property var tabs: []
    property int activeTabIndex: 0
    property bool focusActive: false
    property int focusedIndex: 0 // 0..tabs.length-1 = tabs, tabs.length = Quick Guide, tabs.length+1 = Settings, tabs.length+2 = Power
    property string clockText: ""
    property string dateText: ""
    property bool gamepadConnected: false
    property bool wifiEnabled: false
    property bool bluetoothEnabled: false
    property real uiScale: 1.0

    signal tabActivated(int index)
    signal guideClicked()
    signal settingsClicked()
    signal powerClicked()

    readonly property real sidePad: Math.max(44, Math.min(86, Math.round(root.width * 0.045)))
    readonly property int topPad: Math.round(36 * uiScale)
    readonly property int bottomPad: Math.round(10 * uiScale)
    readonly property int chipHeight: Math.round(48 * uiScale)
    readonly property int statusSize: Math.round(44 * uiScale)
    readonly property int actionBtnSize: Math.round(46 * uiScale)

    implicitHeight: topPad + chipHeight + Math.round(16 * uiScale) + bottomPad

    onFocusedIndexChanged: {
        if (focusActive && focusedIndex >= 0 && focusedIndex < tabs.length) {
            tabList.positionViewAtIndex(focusedIndex, ListView.Contain)
        }
    }

    onActiveTabIndexChanged: {
        if (activeTabIndex >= 0 && activeTabIndex < tabs.length) {
            tabList.positionViewAtIndex(activeTabIndex, ListView.Contain)
        }
    }

    RowLayout {
        anchors.fill: parent
        anchors.topMargin: root.topPad
        anchors.bottomMargin: root.bottomPad
        anchors.leftMargin: root.sidePad
        anchors.rightMargin: root.sidePad
        spacing: Math.round(16 * root.uiScale)

        // Left: #filters scrollable pill row (padding: 8px 6px, gap: 12px)
        Item {
            Layout.fillWidth: true
            Layout.preferredHeight: root.chipHeight + Math.round(16 * root.uiScale)
            clip: false

            ListView {
                id: tabList
                anchors.fill: parent
                anchors.topMargin: Math.round(8 * root.uiScale)
                anchors.bottomMargin: Math.round(8 * root.uiScale)
                anchors.leftMargin: Math.round(6 * root.uiScale)
                anchors.rightMargin: Math.round(6 * root.uiScale)
                orientation: ListView.Horizontal
                spacing: Math.round(12 * root.uiScale)
                model: root.tabs
                interactive: true
                boundsBehavior: Flickable.StopAtBounds
                clip: false

                delegate: Item {
                    id: chipRoot
                    required property var modelData
                    required property int index

                    readonly property bool isActive: index === root.activeTabIndex
                    readonly property bool isFocused: root.focusActive && index === root.focusedIndex

                    // CRITICAL: Explicit width required by QtQuick horizontal ListView!
                    width: Math.round(chipLabel.implicitWidth + 44 * root.uiScale)
                    height: root.chipHeight
                    z: isFocused ? 5 : (isActive ? 2 : 1)

                    // Soft purple glow halo for .chip.keyfocus (0 0 0 3px #080d1a, 0 0 0 6px #9682fa, 0 0 22px rgba(168,85,247,0.48))
                    Rectangle {
                        visible: chipRoot.isFocused
                        anchors.fill: parent
                        anchors.margins: -Math.round(11 * root.uiScale)
                        radius: height / 2
                        color: Theme.withAlpha(Theme.accent2, 0.22)
                    }
                    Rectangle {
                        visible: chipRoot.isFocused
                        anchors.fill: parent
                        anchors.margins: -Math.round(6 * root.uiScale)
                        radius: height / 2
                        color: Theme.focusKeyRing
                    }
                    Rectangle {
                        visible: chipRoot.isFocused
                        anchors.fill: parent
                        anchors.margins: -Math.round(3 * root.uiScale)
                        radius: height / 2
                        color: Theme.focusGapRing
                    }

                    // Active cyan-purple soft drop shadow (0 4px 18px rgba(168,85,247,0.38))
                    Rectangle {
                        visible: chipRoot.isActive && !chipRoot.isFocused
                        anchors.fill: parent
                        anchors.topMargin: Math.round(3 * root.uiScale)
                        anchors.bottomMargin: -Math.round(4 * root.uiScale)
                        anchors.leftMargin: -Math.round(3 * root.uiScale)
                        anchors.rightMargin: -Math.round(3 * root.uiScale)
                        radius: height / 2
                        color: Theme.withAlpha(Theme.accent2, 0.24)
                    }

                    // Pill body
                    Rectangle {
                        anchors.fill: parent
                        radius: height / 2
                        color: chipRoot.isActive ? Theme.chipGradMid : Theme.chipBg
                        border.width: chipRoot.isActive ? 0 : 1
                        border.color: Theme.chipBorder

                        // Exact 125deg cyan -> indigo -> purple gradient when active
                        gradient: chipRoot.isActive ? activeChipGrad : null

                        Gradient {
                            id: activeChipGrad
                            orientation: Gradient.Horizontal
                            GradientStop { position: 0.0; color: Theme.chipGradStart }
                            GradientStop { position: 0.52; color: Theme.chipGradMid }
                            GradientStop { position: 1.0; color: Theme.chipGradEnd }
                        }

                        Text {
                            id: chipLabel
                            anchors.centerIn: parent
                            text: String(chipRoot.modelData.label || "")
                            color: chipRoot.isActive ? Theme.accentText : Theme.chipText
                            font.family: Theme.fontFamily
                            font.pixelSize: Math.round(16 * root.uiScale)
                            font.weight: chipRoot.isActive ? Font.Bold : Font.DemiBold
                        }

                        MouseArea {
                            anchors.fill: parent
                            hoverEnabled: true
                            cursorShape: Qt.PointingHandCursor
                            onClicked: root.tabActivated(chipRoot.index)
                        }
                    }
                }
            }
        }

        // Right: #top-right (gap: 14px) -> #clock-widget, #status-icons, #settings-btn, #power-btn
        Row {
            Layout.alignment: Qt.AlignVCenter
            spacing: Math.round(14 * root.uiScale)

            // #clock-widget (align-items: baseline, gap: 12px, padding: 4px 6px)
            Row {
                visible: Theme.showClock || Theme.showDate
                anchors.verticalCenter: parent.verticalCenter
                spacing: Math.round(12 * root.uiScale)
                leftPadding: Math.round(6 * root.uiScale)
                rightPadding: Math.round(6 * root.uiScale)

                Text {
                    id: timeLbl
                    visible: Theme.showClock
                    text: root.clockText
                    color: Theme.fg
                    font.family: Theme.fontFamily
                    font.pixelSize: Math.round(22 * root.uiScale)
                    font.weight: Font.Bold
                    font.letterSpacing: 0.44
                }

                Text {
                    visible: Theme.showDate
                    anchors.baseline: timeLbl.baseline
                    text: root.dateText
                    color: Theme.dateTextColor
                    font.family: Theme.fontFamily
                    font.pixelSize: Math.round(16 * root.uiScale)
                    font.weight: Font.Medium
                }
            }

            // #status-icons (gap: 10px, each .st-icon 44x44 radius 12)
            Row {
                visible: Theme.showStatusIcons
                anchors.verticalCenter: parent.verticalCenter
                spacing: Math.round(10 * root.uiScale)

                Repeater {
                    model: [
                        { icon: "controller", active: root.gamepadConnected },
                        { icon: "wifi", active: root.wifiEnabled },
                        { icon: "bluetooth", active: root.bluetoothEnabled }
                    ]
                    delegate: Rectangle {
                        required property var modelData
                        width: root.statusSize
                        height: root.statusSize
                        radius: Math.round(12 * root.uiScale)
                        color: modelData.active ? Theme.statusActiveBg : Theme.statusBtnBg
                        border.width: 1
                        border.color: modelData.active ? Theme.statusActiveBorder : Theme.chipBorder

                        VectorIcon {
                            anchors.centerIn: parent
                            width: Math.round(20 * root.uiScale)
                            height: Math.round(20 * root.uiScale)
                            iconName: modelData.icon
                            color: modelData.active ? Theme.accent : Theme.fg2
                        }
                    }
                }
            }

            // #guide-btn (46x46 radius 12, Quick Guide Bar button next to Settings & Power)
            Item {
                id: guideBtnWrap
                anchors.verticalCenter: parent.verticalCenter
                width: root.actionBtnSize
                height: root.actionBtnSize
                readonly property bool isFocused: root.focusActive && root.focusedIndex === root.tabs.length

                Rectangle {
                    visible: guideBtnWrap.isFocused
                    anchors.fill: parent
                    anchors.margins: -Math.round(11 * root.uiScale)
                    radius: Math.round(22 * root.uiScale)
                    color: Theme.withAlpha(Theme.accent2, 0.22)
                }
                Rectangle {
                    visible: guideBtnWrap.isFocused
                    anchors.fill: parent
                    anchors.margins: -Math.round(6 * root.uiScale)
                    radius: Math.round(17 * root.uiScale)
                    color: Theme.focusKeyRing
                }
                Rectangle {
                    visible: guideBtnWrap.isFocused
                    anchors.fill: parent
                    anchors.margins: -Math.round(3 * root.uiScale)
                    radius: Math.round(14 * root.uiScale)
                    color: Theme.focusGapRing
                }

                Rectangle {
                    anchors.fill: parent
                    radius: Math.round(12 * root.uiScale)
                    color: Theme.topBtnBg
                    border.width: 1
                    border.color: guideHover.containsMouse ? Theme.accent : Theme.chipBorder

                    VectorIcon {
                        anchors.centerIn: parent
                        width: Math.round(20 * root.uiScale)
                        height: Math.round(20 * root.uiScale)
                        iconName: "quick_guide"
                        color: Theme.fg
                        accentColor: guideHover.containsMouse ? Theme.accent : Theme.accent2
                    }

                    MouseArea {
                        id: guideHover
                        anchors.fill: parent
                        hoverEnabled: true
                        cursorShape: Qt.PointingHandCursor
                        onClicked: root.guideClicked()
                    }
                }
            }

            // #settings-btn (46x46 radius 12, full keyfocus ring + glow)
            Item {
                id: settingsBtnWrap
                anchors.verticalCenter: parent.verticalCenter
                width: root.actionBtnSize
                height: root.actionBtnSize
                readonly property bool isFocused: root.focusActive && root.focusedIndex === root.tabs.length + 1

                Rectangle {
                    visible: settingsBtnWrap.isFocused
                    anchors.fill: parent
                    anchors.margins: -Math.round(11 * root.uiScale)
                    radius: Math.round(22 * root.uiScale)
                    color: Theme.withAlpha(Theme.accent2, 0.22)
                }
                Rectangle {
                    visible: settingsBtnWrap.isFocused
                    anchors.fill: parent
                    anchors.margins: -Math.round(6 * root.uiScale)
                    radius: Math.round(17 * root.uiScale)
                    color: Theme.focusKeyRing
                }
                Rectangle {
                    visible: settingsBtnWrap.isFocused
                    anchors.fill: parent
                    anchors.margins: -Math.round(3 * root.uiScale)
                    radius: Math.round(14 * root.uiScale)
                    color: Theme.focusGapRing
                }

                Rectangle {
                    anchors.fill: parent
                    radius: Math.round(12 * root.uiScale)
                    color: Theme.topBtnBg
                    border.width: 1
                    border.color: settingsHover.containsMouse ? Theme.accent : Theme.chipBorder

                    VectorIcon {
                        anchors.centerIn: parent
                        width: Math.round(20 * root.uiScale)
                        height: Math.round(20 * root.uiScale)
                        iconName: "settings"
                        color: Theme.fg
                    }

                    MouseArea {
                        id: settingsHover
                        anchors.fill: parent
                        hoverEnabled: true
                        cursorShape: Qt.PointingHandCursor
                        onClicked: root.settingsClicked()
                    }
                }
            }

            // #power-btn (46x46 radius 12, full keyfocus ring + red hover)
            Item {
                id: powerBtnWrap
                anchors.verticalCenter: parent.verticalCenter
                width: root.actionBtnSize
                height: root.actionBtnSize
                readonly property bool isFocused: root.focusActive && root.focusedIndex === root.tabs.length + 2

                Rectangle {
                    visible: powerBtnWrap.isFocused
                    anchors.fill: parent
                    anchors.margins: -Math.round(11 * root.uiScale)
                    radius: Math.round(22 * root.uiScale)
                    color: Theme.withAlpha(Theme.accent2, 0.22)
                }
                Rectangle {
                    visible: powerBtnWrap.isFocused
                    anchors.fill: parent
                    anchors.margins: -Math.round(6 * root.uiScale)
                    radius: Math.round(17 * root.uiScale)
                    color: Theme.focusKeyRing
                }
                Rectangle {
                    visible: powerBtnWrap.isFocused
                    anchors.fill: parent
                    anchors.margins: -Math.round(3 * root.uiScale)
                    radius: Math.round(14 * root.uiScale)
                    color: Theme.focusGapRing
                }

                Rectangle {
                    anchors.fill: parent
                    radius: Math.round(12 * root.uiScale)
                    color: Theme.topBtnBg
                    border.width: 1
                    border.color: powerHover.containsMouse ? Theme.danger : Theme.chipBorder

                    VectorIcon {
                        anchors.centerIn: parent
                        width: Math.round(20 * root.uiScale)
                        height: Math.round(20 * root.uiScale)
                        iconName: "power"
                        color: powerHover.containsMouse ? "#fecaca" : Theme.fg
                    }

                    MouseArea {
                        id: powerHover
                        anchors.fill: parent
                        hoverEnabled: true
                        cursorShape: Qt.PointingHandCursor
                        onClicked: root.powerClicked()
                    }
                }
            }
        }
    }
}
