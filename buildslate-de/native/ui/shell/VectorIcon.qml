import QtQuick

// Crisp vector icons drawn via QtQuick Canvas so zero external SVG deps or text glyphs are needed.
// Supported names: "gear" | "power" | "gamepad" | "volume" | "mute" | "apps" | "update" | "legacy" | "guide"
Canvas {
    id: icon
    property string name: "gear"
    property color strokeColor: "#f2f4f8"
    property real lineWidth: 2.0

    implicitWidth: 22
    implicitHeight: 22
    onNameChanged: requestPaint()
    onStrokeColorChanged: requestPaint()
    onLineWidthChanged: requestPaint()
    onWidthChanged: requestPaint()
    onHeightChanged: requestPaint()

    onPaint: {
        var ctx = getContext("2d")
        ctx.reset()
        var w = width
        var h = height
        var s = Math.min(w, h) / 24.0
        ctx.save()
        ctx.translate((w - 24 * s) / 2, (h - 24 * s) / 2)
        ctx.scale(s, s)
        ctx.strokeStyle = strokeColor.toString()
        ctx.fillStyle = strokeColor.toString()
        ctx.lineWidth = lineWidth
        ctx.lineCap = "round"
        ctx.lineJoin = "round"

        if (name === "power") {
            ctx.beginPath()
            ctx.arc(12, 13, 7.2, -Math.PI * 0.25, Math.PI * 1.25, false)
            ctx.stroke()
            ctx.beginPath()
            ctx.moveTo(12, 3.8)
            ctx.lineTo(12, 11.2)
            ctx.stroke()
        } else if (name === "gear") {
            // Outer gear teeth ring
            var cx = 12, cy = 12
            ctx.beginPath()
            for (var i = 0; i < 8; i++) {
                var a = (i * Math.PI) / 4
                var x1 = cx + Math.cos(a) * 6.8
                var y1 = cy + Math.sin(a) * 6.8
                var x2 = cx + Math.cos(a) * 9.5
                var y2 = cy + Math.sin(a) * 9.5
                ctx.moveTo(x1, y1)
                ctx.lineTo(x2, y2)
            }
            ctx.lineWidth = lineWidth + 0.8
            ctx.stroke()
            ctx.lineWidth = lineWidth
            ctx.beginPath()
            ctx.arc(cx, cy, 6.2, 0, Math.PI * 2)
            ctx.stroke()
            ctx.beginPath()
            ctx.arc(cx, cy, 2.5, 0, Math.PI * 2)
            ctx.stroke()
        } else if (name === "gamepad") {
            ctx.beginPath()
            ctx.roundedRect(3.2, 7.2, 17.6, 9.6, 4.8, 4.8)
            ctx.stroke()
            // D-pad cross
            ctx.beginPath()
            ctx.moveTo(8.2, 10.2)
            ctx.lineTo(8.2, 13.8)
            ctx.moveTo(6.4, 12)
            ctx.lineTo(10, 12)
            ctx.stroke()
            // AB dots
            ctx.beginPath()
            ctx.arc(15.2, 11.2, 1.0, 0, Math.PI * 2)
            ctx.arc(17.1, 12.9, 1.0, 0, Math.PI * 2)
            ctx.fill()
        } else if (name === "volume" || name === "mute") {
            ctx.beginPath()
            ctx.moveTo(4, 9.2)
            ctx.lineTo(8.2, 9.2)
            ctx.lineTo(12.6, 5.6)
            ctx.lineTo(12.6, 18.4)
            ctx.lineTo(8.2, 14.8)
            ctx.lineTo(4, 14.8)
            ctx.closePath()
            ctx.stroke()
            if (name === "volume") {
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
        } else if (name === "apps" || name === "guide") {
            // Rounded 2x2 launcher grid matching dock apps icon
            ctx.beginPath()
            ctx.roundedRect(4.2, 4.2, 6.4, 6.4, 2, 2)
            ctx.roundedRect(13.4, 4.2, 6.4, 6.4, 2, 2)
            ctx.roundedRect(4.2, 13.4, 6.4, 6.4, 2, 2)
            ctx.stroke()
            ctx.beginPath()
            ctx.moveTo(16.6, 13.6)
            ctx.lineTo(16.6, 19.6)
            ctx.moveTo(13.6, 16.6)
            ctx.lineTo(19.6, 16.6)
            ctx.stroke()
        } else if (name === "update") {
            ctx.beginPath()
            ctx.arc(12, 12, 7.2, -Math.PI * 0.15, Math.PI * 1.45, false)
            ctx.stroke()
            // Arrow head
            ctx.beginPath()
            ctx.moveTo(12.6, 3.6)
            ctx.lineTo(16.6, 4.8)
            ctx.lineTo(14.5, 8.4)
            ctx.stroke()
        } else if (name === "legacy") {
            // Curved return arrow back to v0.7.41
            ctx.beginPath()
            ctx.moveTo(9, 7.5)
            ctx.lineTo(4.5, 11.5)
            ctx.lineTo(9, 15.5)
            ctx.stroke()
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
