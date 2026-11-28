import test from 'node:test'
import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { vertexSource, fragmentSource } from '../source/display/shaders/procedural-wallpaper.js'

test('cube wallpaper compiles and keeps three aligned faces across tile sizes and resolutions', async () => {
  const browser = await chromium.launch({
    channel: process.env.PLAYWRIGHT_CHANNEL || 'chrome',
    headless: true,
    args: ['--enable-unsafe-swiftshader'],
  })
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 900 } })
    const results = await page.evaluate(({ vertexSource, fragmentSource }) => {
      const canvas = document.createElement('canvas')
      document.body.style.margin = '0'
      document.body.append(canvas)
      const gl = canvas.getContext('webgl', { preserveDrawingBuffer: true })
      if (!gl) throw new Error('WebGL unavailable')
      const program = gl.createProgram()
      for (const [type, source] of [[gl.VERTEX_SHADER, vertexSource], [gl.FRAGMENT_SHADER, fragmentSource]]) {
        const shader = gl.createShader(type)
        gl.shaderSource(shader, source)
        gl.compileShader(shader)
        if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(shader))
        gl.attachShader(program, shader)
      }
      gl.linkProgram(program)
      if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program))
      gl.useProgram(program)
      gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer())
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW)
      const position = gl.getAttribLocation(program, 'position')
      gl.enableVertexAttribArray(position)
      gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0)
      const uniform = name => gl.getUniformLocation(program, name)
      gl.uniform1f(uniform('screenMode'), 1)
      gl.uniform1f(uniform('effect'), 0)
      // Distinct colours identify faces independently of theme brightness.
      gl.uniform3f(uniform('cssC1'), 1, 0, 0)
      gl.uniform3f(uniform('cssC2'), 0, 1, 0)
      gl.uniform3f(uniform('cssC3'), 0, 0, 1)
      const results = []
      for (const size of [100, 200, 300, 400]) {
        for (const scale of [1, 0.64]) {
          canvas.width = Math.round(1280 * scale)
          canvas.height = Math.round(900 * scale)
          gl.viewport(0, 0, canvas.width, canvas.height)
          gl.uniform2f(uniform('resolution'), canvas.width, canvas.height)
          gl.uniform2f(uniform('viewport'), 1280, 900)
          gl.uniform1f(uniform('tileScale'), size)
          for (const phase of [0, 1.7]) {
            gl.uniform1f(uniform('phase'), phase)
            // Cancel drift to inspect the same world-space vertices at both times.
            gl.uniform2f(uniform('offset'), -Math.sin(phase) * 96, -Math.cos(phase) * 80)
            gl.drawArrays(gl.TRIANGLES, 0, 3)
            const colourAt = (x, y) => {
              const pixel = new Uint8Array(4)
              gl.readPixels(Math.floor(x * canvas.width / 1280), canvas.height - 1 - Math.floor(y * canvas.height / 900), 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel)
              return Array.from(pixel)
            }
            // Sample each face, then the matching faces in adjacent cubes
            // across the staggered row and the horizontal repeat.
            const cx = size * 0.5, cy = size * Math.sqrt(3) * 0.5
            const faces = [[0, -0.2], [-0.2, 0.1], [0.2, 0.1]]
            const samples = faces.map(([x, y]) => colourAt(cx + x * size, cy + y * size))
            const repeat = faces.map(([x, y]) => colourAt(cx + (x + 1) * size, cy + y * size))
            const stagger = faces.map(([x, y]) => colourAt(cx + (x + 0.5) * size, cy + (y + Math.sqrt(3) / 2) * size))
            results.push({ size, scale, phase, samples, repeat, stagger, error: gl.getError() })
          }
        }
      }
      return results
    }, { vertexSource, fragmentSource })
    for (const result of results) {
      const context = JSON.stringify({ size: result.size, scale: result.scale, phase: result.phase })
      assert.equal(result.error, 0, context)
      assert.deepEqual(result.samples, [[0, 255, 0, 255], [255, 0, 0, 255], [0, 0, 255, 255]], context)
      assert.deepEqual(result.repeat, result.samples, `horizontal seam: ${context}`)
      assert.deepEqual(result.stagger, result.samples, `staggered seam: ${context}`)
    }
  } finally {
    await browser.close()
  }
})
