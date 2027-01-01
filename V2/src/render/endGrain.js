// The log cross section is parameterized in radii. Subpixel rings and
// cracks fade to their expected coverage with distance. Only sawn faces
// execute this path. Ordinary beam, trim and window UVs stay below 26.
export const rings = /* glsl */ `
  if (vMapUv.x > 48.0) {
    vec2 section = vMapUv - vec2(64.,0.);
    vec2 logIndex = floor(section * (1./3.) + .5);
    vec2 cut = section - 3.*logIndex;
    float id = dot(logIndex,vec2(.73,1.51));
    float rr = length(cut);
    float width = max(fwidth(rr),.001);
    float fleck = dbFinish.r - 1.;
    float earlyWood = rr + .031*sin(7.*cut.y+id)*sin(6.*cut.x) + .021*sin(19.*rr+id);
    float ring = earlyWood * (8. + 5.*fract(id));
    float grain = abs(fract(ring)-.5);
    float thin = 1.-smoothstep(.028,.112+width*4.,grain);
    float line = mix(thin,.135,smoothstep(.012,.095,width));
    float dark = 1. - smoothstep(.023,.125,rr);
    float split = abs(cut.y + .07*sin(13.*rr+id) + .052*sin(39.*rr+id) + .012*fleck);
    float check = (1.-smoothstep(.002,.014+width*.82,split))*smoothstep(.28,.75,cut.x);
    float seed = abs(dot(cut,vec2(.75,.661))+.026*sin(31.*rr+id));
    check += (1.-smoothstep(.002,.022+width*.72,seed))*smoothstep(.45,.78,-cut.x+cut.y*.31);
    float bark = smoothstep(.745,.925,rr+fleck*.032);
    float tint = (1.06+.62*fleck)*(1.-.34*line-.35*dark-.62*check);
    dbFinish.r = max(.06,tint)*mix(1.,.235,bark);
    dbFinish.g = 1.13+.09*line;
    diffuseColor.rgb *= mix(vec3(1.09,1.015,.96),vec3(.82,.72,.64),bark);
  }
`;
