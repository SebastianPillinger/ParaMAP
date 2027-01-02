#!/bin/sh
# Erzeugt vendor/three/three.js: nur die Teile von three.js, die flight3d.js braucht, als klassisches Skript.
# So geht die Seite auch, wenn index.html direkt aus dem Dateimanager geöffnet wird.
set -e
out="$(cd "$(dirname "$0")/.." && pwd)/vendor/three"
tmp="$(mktemp -d)"
cd "$tmp"
npm init -y >/dev/null
npm install --silent three@0.188.0 esbuild@0.28.2
cat > entry.js <<'JS'
export { WebGLRenderer, Scene, PerspectiveCamera, Mesh, Group, BufferGeometry, BufferAttribute, Float32BufferAttribute, MeshBasicMaterial, LineBasicMaterial, Line, LineSegments, ShaderMaterial, SphereGeometry, CanvasTexture, DataTexture, FogExp2, Color, Vector2, Vector3, Vector4, Matrix4, Frustum, Sphere, DoubleSide, BackSide, SRGBColorSpace, LinearMipmapLinearFilter, LinearFilter, NearestFilter, RedFormat, FloatType } from "three";
JS
npx esbuild entry.js --bundle --minify --format=iife --global-name=THREE --legal-comments=inline --outfile="$out/three.js"
cp node_modules/three/LICENSE "$out/LICENSE"
