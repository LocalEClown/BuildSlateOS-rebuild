import QtQuick
import tokens 1.0

// Crisp two-tone vector icons drawn via QtQuick Canvas (zero external SVG dependencies).
// Matches buildslate-de two-tone cyan (#6ee7ff) + purple (#a855f7) dock, topbar & guide glyphs.
Canvas {
    id: icon
    property string name: "gear"
    property string iconName: name
    property color strokeColor: Theme.accent
    property color color: strokeColor
    property color accentColor: Theme.accent2
    property real lineWidth: 2.0

    implicitWidth: 24
    implicitHeight: 24
    onNameChanged: { iconName = name; requestPaint() }
    onIconNameChanged: requestPaint()
    onStrokeColorChanged: { color = strokeColor; requestPaint() }
    onColorChanged: requestPaint()
    onAccentColorChanged: requestPaint()
    onLineWidthChanged: requestPaint()
    onWidthChanged: requestPaint()
    onHeightChanged: requestPaint()

    onPaint: {
        var ctx = getContext("2d")
        ctx.reset()
        var w = width
        var h = height
        if (w <= 0 || h <= 0) return
        var s = Math.min(w, h) / 24.0
        ctx.save()
        ctx.translate((w - 24 * s) / 2, (h - 24 * s) / 2)
        ctx.scale(s, s)
        var glyph = String(iconName || name || "gear")
        var c1 = Qt.color(color).toString()
        var c2 = Qt.color(accentColor).toString()
        ctx.strokeStyle = c1
        ctx.fillStyle = c1
        ctx.lineWidth = lineWidth
        ctx.lineCap = "round"
        ctx.lineJoin = "round"

        if (glyph === "power") {
            ctx.beginPath()
            ctx.arc(12, 13, 7.2, -Math.PI * 0.25, Math.PI * 1.25, false)
            ctx.stroke()
            ctx.beginPath()
            ctx.moveTo(12, 3.8)
            ctx.lineTo(12, 11.2)
            ctx.stroke()
        } else if (glyph === "gear" || glyph === "settings") {
            var cx = 12, cy = 12
            ctx.strokeStyle = c1
            ctx.beginPath()
            for (var i = 0; i < 8; i++) {
                var a = (i * Math.PI) / 4
                ctx.moveTo(cx + Math.cos(a) * 6.8, cy + Math.sin(a) * 6.8)
                ctx.lineTo(cx + Math.cos(a) * 9.5, cy + Math.sin(a) * 9.5)
            }
            ctx.lineWidth = lineWidth + 0.8
            ctx.stroke()
            ctx.lineWidth = lineWidth
            ctx.beginPath()
            ctx.arc(cx, cy, 6.2, 0, Math.PI * 2)
            ctx.stroke()
            ctx.strokeStyle = c2
            ctx.beginPath()
            ctx.arc(cx, cy, 2.7, 0, Math.PI * 2)
            ctx.stroke()
        } else if (glyph === "gamepad" || glyph === "controller") {
            ctx.beginPath()
            ctx.roundedRect(2.8, 7.2, 18.4, 9.6, 4.8, 4.8)
            ctx.stroke()
            ctx.beginPath()
            ctx.moveTo(8.0, 10.2)
            ctx.lineTo(8.0, 13.8)
            ctx.moveTo(6.2, 12)
            ctx.lineTo(9.8, 12)
            ctx.stroke()
            ctx.beginPath()
            ctx.arc(15.2, 11.2, 1.0, 0, Math.PI * 2)
            ctx.arc(17.2, 12.9, 1.0, 0, Math.PI * 2)
            ctx.fill()
        } else if (glyph === "wifi") {
            ctx.beginPath()
            ctx.arc(12, 17.8, 10.2, -Math.PI * 0.78, -Math.PI * 0.22, false)
            ctx.stroke()
            ctx.beginPath()
            ctx.arc(12, 17.8, 6.6, -Math.PI * 0.76, -Math.PI * 0.24, false)
            ctx.stroke()
            ctx.beginPath()
            ctx.arc(12, 17.8, 3.2, -Math.PI * 0.74, -Math.PI * 0.26, false)
            ctx.stroke()
            ctx.beginPath()
            ctx.arc(12, 18.2, 1.35, 0, Math.PI * 2)
            ctx.fill()
        } else if (glyph === "bluetooth") {
            ctx.beginPath()
            ctx.moveTo(7.4, 8.0)
            ctx.lineTo(16.6, 16.0)
            ctx.lineTo(12.0, 20.0)
            ctx.lineTo(12.0, 4.0)
            ctx.lineTo(16.6, 8.0)
            ctx.lineTo(7.4, 16.0)
            ctx.stroke()
        } else if (glyph === "volume" || glyph === "mute" || glyph === "volume_mute") {
            ctx.beginPath()
            ctx.moveTo(4, 9.2)
            ctx.lineTo(8.2, 9.2)
            ctx.lineTo(12.6, 5.6)
            ctx.lineTo(12.6, 18.4)
            ctx.lineTo(8.2, 14.8)
            ctx.lineTo(4, 14.8)
            ctx.closePath()
            ctx.stroke()
            if (glyph === "volume") {
                ctx.beginPath()
                ctx.arc(12.6, 12, 3.6, -Math.PI * 0.32, Math.PI * 0.32)
                ctx.stroke()
                ctx.beginPath()
                ctx.arc(12.6, 12, 6.5, -Math.PI * 0.35, Math.PI * 0.35)
                ctx.stroke()
            } else {
                ctx.beginPath()
                ctx.moveTo(15.8, 9.2)
                ctx.lineTo(20.2, 14.8)
                ctx.moveTo(20.2, 9.2)
                ctx.lineTo(15.8, 14.8)
                ctx.stroke()
            }
        } else if (glyph === "hud") {
            ctx.beginPath()
            ctx.roundedRect(3.2, 5.2, 17.6, 13.6, 2.8, 2.8)
            ctx.stroke()
            ctx.strokeStyle = c2
            ctx.beginPath()
            ctx.moveTo(6.2, 14.8)
            ctx.lineTo(9.4, 10.6)
            ctx.lineTo(12.6, 13.0)
            ctx.lineTo(17.4, 8.4)
            ctx.stroke()
        } else if (glyph === "theme") {
            ctx.beginPath()
            ctx.arc(12, 12, 7.6, 0, Math.PI * 2)
            ctx.stroke()
            ctx.fillStyle = c2
            ctx.beginPath()
            ctx.arc(12, 12, 7.6, -Math.PI * 0.5, Math.PI * 0.5, false)
            ctx.closePath()
            ctx.fill()
        } else if (glyph === "apps" || glyph === "addApp" || glyph === "add_app" || glyph === "guide") {
            ctx.strokeStyle = c1
            ctx.beginPath()
            ctx.roundedRect(3.8, 3.8, 6.8, 6.8, 2.0, 2.0)
            ctx.roundedRect(13.4, 3.8, 6.8, 6.8, 2.0, 2.0)
            ctx.roundedRect(3.8, 13.4, 6.8, 6.8, 2.0, 2.0)
            ctx.stroke()
            ctx.strokeStyle = c2
            ctx.beginPath()
            ctx.moveTo(16.8, 13.6)
            ctx.lineTo(16.8, 20.0)
            ctx.moveTo(13.6, 16.8)
            ctx.lineTo(20.0, 16.8)
            ctx.stroke()
        } else if (glyph === "steam") {
            ctx.fillStyle = c1
            ctx.beginPath()
            ctx.arc(12, 12, 9.5, 0, Math.PI * 2)
            ctx.fill()
            ctx.strokeStyle = "#182442"
            ctx.fillStyle = "#182442"
            ctx.lineWidth = 2.0
            ctx.beginPath()
            ctx.arc(15.4, 9.4, 3.1, 0, Math.PI * 2)
            ctx.stroke()
            ctx.beginPath()
            ctx.arc(15.4, 9.4, 1.3, 0, Math.PI * 2)
            ctx.fill()
            ctx.beginPath()
            ctx.arc(9.8, 15.8, 2.5, 0, Math.PI * 2)
            ctx.stroke()
            ctx.lineWidth = 2.6
            ctx.beginPath()
            ctx.moveTo(2.8, 13.2)
            ctx.lineTo(8.0, 15.2)
            ctx.stroke()
            ctx.lineWidth = 2.1
            ctx.beginPath()
            ctx.moveTo(11.6, 14.3)
            ctx.lineTo(13.6, 11.4)
            ctx.stroke()
        } else if (glyph === "gog") {
            ctx.textAlign = "center"
            ctx.textBaseline = "middle"
            ctx.fillStyle = c1
            ctx.font = "bold 9px sans-serif"
            ctx.fillText("gog", 12, 8.8)
            ctx.fillStyle = c2
            ctx.font = "bold 7px sans-serif"
            ctx.fillText("com", 12, 16.2)
        } else if (glyph === "luna") {
            var grad = ctx.createLinearGradient(5, 4, 19, 19)
            grad.addColorStop(0.0, c1)
            grad.addColorStop(1.0, c2)
            ctx.strokeStyle = grad
            ctx.fillStyle = grad
            ctx.lineWidth = 2.4
            ctx.beginPath()
            ctx.moveTo(12, 5.4)
            ctx.lineTo(18.2, 16.8)
            ctx.lineTo(5.8, 16.8)
            ctx.closePath()
            ctx.stroke()
            ctx.beginPath()
            ctx.arc(12, 5.4, 2.2, 0, Math.PI * 2)
            ctx.arc(18.2, 16.8, 2.2, 0, Math.PI * 2)
            ctx.arc(5.8, 16.8, 2.2, 0, Math.PI * 2)
            ctx.fill()
        } else if (glyph === "steamlink") {
            ctx.fillStyle = c1
            ctx.beginPath()
            ctx.roundedRect(3.2, 7.2, 17.6, 9.8, 4.9, 4.9)
            ctx.fill()
            ctx.strokeStyle = "#182442"
            ctx.fillStyle = "#182442"
            ctx.lineWidth = 1.9
            ctx.beginPath()
            ctx.moveTo(8.2, 10.1)
            ctx.lineTo(8.2, 14.1)
            ctx.moveTo(6.2, 12.1)
            ctx.lineTo(10.2, 12.1)
            ctx.stroke()
            ctx.beginPath()
            ctx.arc(15.2, 11.1, 1.15, 0, Math.PI * 2)
            ctx.arc(17.4, 13.0, 1.15, 0, Math.PI * 2)
            ctx.fill()
        } else if (glyph === "epic") {
            ctx.strokeStyle = c1
            ctx.beginPath()
            ctx.moveTo(6, 4.2)
            ctx.lineTo(18, 4.2)
            ctx.lineTo(18, 15.2)
            ctx.lineTo(12, 20.2)
            ctx.lineTo(6, 15.2)
            ctx.closePath()
            ctx.stroke()
            ctx.fillStyle = c2
            ctx.font = "bold 9px sans-serif"
            ctx.textAlign = "center"
            ctx.textBaseline = "middle"
            ctx.fillText("E", 12, 11.2)
        } else if (glyph === "amazon") {
            ctx.fillStyle = c1
            ctx.font = "bold 11px sans-serif"
            ctx.textAlign = "center"
            ctx.textBaseline = "middle"
            ctx.fillText("a", 12, 10.0)
            ctx.strokeStyle = c2
            ctx.beginPath()
            ctx.arc(12, 11.2, 6.2, Math.PI * 0.2, Math.PI * 0.8)
            ctx.stroke()
        } else if (glyph === "psremote") {
            ctx.fillStyle = c1
            ctx.font = "bold 9px sans-serif"
            ctx.textAlign = "center"
            ctx.textBaseline = "middle"
            ctx.fillText("PS", 12, 12.2)
        } else if (glyph === "xboxgp") {
            ctx.strokeStyle = c1
            ctx.beginPath()
            ctx.arc(12, 12, 8.2, 0, Math.PI * 2)
            ctx.stroke()
            ctx.strokeStyle = c2
            ctx.beginPath()
            ctx.moveTo(7.4, 7.6)
            ctx.lineTo(16.6, 16.4)
            ctx.moveTo(16.6, 7.6)
            ctx.lineTo(7.4, 16.4)
            ctx.stroke()
        } else if (glyph === "update" || glyph === "refresh") {
            ctx.beginPath()
            ctx.arc(12, 12, 7.2, -Math.PI * 0.15, Math.PI * 1.45, false)
            ctx.stroke()
            ctx.strokeStyle = c2
            ctx.beginPath()
            ctx.moveTo(12.6, 3.6)
            ctx.lineTo(16.6, 4.8)
            ctx.lineTo(14.5, 8.4)
            ctx.stroke()
        } else if (glyph === "legacy") {
            ctx.beginPath()
            ctx.moveTo(9, 7.5)
            ctx.lineTo(4.5, 11.5)
            ctx.lineTo(9, 15.5)
            ctx.stroke()
            ctx.strokeStyle = c2
            ctx.beginPath()
            ctx.moveTo(4.8, 11.5)
            ctx.lineTo(14.5, 11.5)
            ctx.arc(14.5, 15, 3.5, -Math.PI / 2, Math.PI / 2, false)
            ctx.lineTo(11, 18.5)
            ctx.stroke()
        }
        ctx.restore()
    }
}
