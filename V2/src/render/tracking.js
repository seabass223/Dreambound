// The desk teletype is the same phosphor screen before, during and
// after the observation. Keep its existing red/green text and halo.
// Use the blue channel for the tracking plate, including tabular digits.
// Typing, blink and pointing changes only update uniforms.
export function trackingPlate(g, w, h) {
  g.save();
  g.globalCompositeOperation = 'lighter';
  g.scale(w / 1280, h / 948);
  g.fillStyle = g.strokeStyle = '#00f';
  const type = (x, y, text, size = 39, weight = 500) => {
    g.font = weight + ' ' + size + 'px "DejaVu Sans Mono", "Menlo", monospace';
    g.fillText(text, x, y);
  };
  const bar = (x, y, width, height) => g.fillRect(x, y, width, height);
  const rule = (y) => bar(95, y, 1090, 3);
  type(100, 124, 'MOUNTAIN OBSERVATORY', 52, 700);
  type(936, 122, 'TELETYPE', 42);
  rule(154);
  type(97, 238, 'TELESCOPE POSITION', 40);
  type(102, 342, 'AZIMUTH', 49, 700);
  type(102, 443, 'ALTITUDE', 49, 700);
  type(962, 339, 'DEG', 40);
  type(962, 440, 'DEG', 40);
  rule(504);
  type(103, 590, 'DOME DRIVE', 40);
  type(801, 590, '[ ONLINE ]', 39);
  type(103, 668, 'GUIDE CAMERA', 40);
  type(801, 668, '[ ONLINE ]', 39);
  type(103, 746, 'RECEIVER', 40);
  type(801, 746, '[  OPEN  ]', 39);
  type(103, 831, '>', 46, 700);
  rule(860);
  // The shader masks this bottom strip in the idle display. Glyphs are
  // made in the same raster to avoid another texture or draw call.
  for (let i = 0; i < 10; i++) {
    g.textAlign = 'center';
    type(45 + i * 85, 937, String(i), 67, 700);
  }
  g.restore();
}
export const trackingGLSL = /* glsl */ `
uniform vec2 uTracking;
float teletype(vec2 p,float id,float old){
 if(abs(id-1.)>.4 || uMsgId>-.5)return old;
 vec2 xy=vec2(p.x,1.-p.y)*vec2(1280.,948.);
 float plate=texture2D(uMsg,p).b*(1.-step(867.,xy.y));
 bool top=xy.y<374.;
 // Glyph centres 502, 577, 652, 777 and 852. Decimal point 716.
 float slot=floor((xy.x-464.-50.*step(713.,xy.x))/75.);
 float x=xy.x-(502.+75.*slot+50.*step(3.,slot));
 float y=xy.y-(top?313.:414.);
 float value=top?mod(floor(uTracking.x*100.+.5),36000.):floor(uTracking.y*100.+.5);
 float divisor=slot<.5?10000.:slot<1.5?1000.:slot<2.5?100.:slot<3.5?10.:1.;
 float digit=mod(floor(value/divisor),10.);
 vec2 texel=vec2((45.+digit*85.+x*.85)/1280.,1.-(912.+y*.91)/948.);
 vec2 mx=dFdx(p),my=dFdy(p);
 float lit=textureGrad(uMsg,texel,mx,my).b;
 if(xy.x>459. && xy.x<904. && abs(y)<41. && slot>=0. && slot<5. && abs(x)<30.)plate+=lit;
 float f=length(vec2(xy.x-716.,y-22.));
 plate+=1.-smoothstep(4.,8.,f);
 vec2 cursor=abs(xy-vec2(167.,816.));
 plate+=step(cursor.x,14.)*step(cursor.y,17.)*step(.41,fract(.79*uObsTime));
 return plate*1.27;
}`;
