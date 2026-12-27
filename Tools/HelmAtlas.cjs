'use strict';
// Developer-only. Bake original menu symbols and composable squad portraits.
// NODE_PATH must include @napi-rs/canvas. The Windows build only reads the raw atlas.
const {createCanvas,Path2D}=require('@napi-rs/canvas');
const fs=require('node:fs'),path=require('node:path');
const icons=["Map","Rules","Teams","Cat","Bot","Skill","Crate","Play","Flag","Palette","Tag","Breed","Fur","Eye","Hat","Body","Outfit","Mood","Mic","Language","Mouse","Save","Globe","Invite","Book","Clock","Heart","Wind","Star","Trophy","Pause","Back","Restart","Exit","Warning","Target","Pin","Bolt","Shield","Dice","Music","FlagEnd","Medal","Lock","People","Home"];
const atlas=createCanvas(2048,1024), dest=atlas.getContext('2d');
const slot=createCanvas(384,384),g=slot.getContext('2d');
const navy='#12132a',milk='#fff2ca',honey='#ffbd40',rust='#ba4b2f',red='#ff5262',rose='#ff87b1',sea='#2bd8c5',lagoon='#0f758b',blue='#6ba9ff',sky='#b4edff',purple='#a883ff',steel='#686489',snow='#fff8ed',green='#9ee953';
function shape(fill,p,weight=4,edge=navy){
 const q=new Path2D(p);if(fill){g.fillStyle=fill;g.fill(q)}
 if(weight){g.lineWidth=weight;g.strokeStyle=edge;g.stroke(q)}
}
function line(col,p,w=4){shape(null,p,w,col)}
function box(fill,x,y,w,h,r=0,d=4){
 g.beginPath();g.roundRect(x,y,w,h,r);g.fillStyle=fill;g.fill();
 if(d){g.strokeStyle=navy;g.lineWidth=d;g.stroke()}
}
function dot(c,x,y,r,b=0,h=r){
 g.beginPath();g.ellipse(x,y,r,h,0,0,2*Math.PI);g.fillStyle=c;g.fill();
 if(b){g.strokeStyle=navy;g.lineWidth=b;g.stroke()}
}
function local(x,y,scale,rot,draw){g.save();g.translate(x,y);g.rotate(rot);g.scale(scale,scale);draw();g.restore()}
function star(x,y,r,fill=honey,b=3){
 let d='';for(let i=0;i<10;i++){let a=Math.PI*i/5,t=i%2?r*.52:r;d+=(i?'L':'M')+(x+Math.sin(a)*t)+' '+(y-Math.cos(a)*t)}shape(fill,d+'Z',b)
}
function paw(x,y,r,c){local(x,y,r/22,-.15,()=>{
 dot(c,0,7,13,0,10);for(const d of [-1,1]){dot(c,d*15,-4,4.2,0,5.7);dot(c,d*6,-12,4.8,0,6.1)}
})}
function head(x,y,r,c){local(x,y,r/39,0,()=>{
 shape(c,'M-34 -12L-33 -34L-13 -21Q0 -25 13 -21L33 -34L34 -10C57 32 -51 35 -34 -12Z',5);
 line(navy,'M-20 -6L-8 -3M20 -6L8 -3',5);dot(navy,0,4,4);dot(milk,-14,5,4);dot(milk,14,5,4);
})}
function person(x,y,s,c){local(x,y,s,0,()=>{shape(c,'M-23 27Q-22 -8 0 -7Q22 -8 23 27Z');dot(c,0,-12,17,4);dot(milk,-6,-19,4)})}
function emblem(id){
 switch(id){
 case 'Map':shape(milk,'M7 21L34 11L62 21L91 12V77L62 88L34 77L7 88Z');shape(sea,'M12 24L33 17V72L12 80ZM64 26L86 19V73L64 82Z',0);line(lagoon,'M18 57L36 42L50 57L76 32',6);dot(red,65,41,20,4);shape(red,'M48 51L65 77L83 50',0);dot(milk,65,41,8,2);break;
 case 'Rules':box(rust,19,14,62,76,6);box(milk,25,11,54,71,4);box(honey,35,7,30,14,4);for(const y of [37,54,71]){line(lagoon,'M32 '+(y-3)+'l4 4 7 -8',5);line(navy,'M51 '+(y-1)+'h18',4)}break;
 case 'Teams':head(27,39,23,blue);head(72,39,23,red);head(50,66,34,honey);break;
 case 'Cat':head(50,55,43,honey);line(rust,'M43 32l5 8M58 32l-4 8');line(milk,'M17 61L8 64M83 61L92 64');break;
 case 'Bot':line(milk,'M50 17V40',6);dot(red,50,16,8,3);box(steel,7,42,86,24,7);box(blue,14,28,72,56,14);box(navy,22,38,56,30,10);for(let x of [36,64])box(sea,x-4,44,8,17,4,0);line(sky,'M34 75h32');break;
 case 'Skill':for(let i=0;i<3;i++){let y=53-21*i;shape([red,honey,milk][i],'M17 '+(y+17)+'l33 -17 33 17v18l-33 -16 -33 16Z',3)}break;
 case 'Crate':box(rust,12,16,76,69,3);line(honey,'M20 24L80 78M20 78L80 24',10);for(let y of [14,71])box(honey,8,y,84,15,2);dot(sea,50,50,20,4);paw(50,50,16,navy);break;
 case 'Play':shape(sea,'M22 9L90 50L22 91Z',6);shape(sky,'M29 22L65 45L29 37Z',0);break;
 case 'Flag':case 'FlagEnd':line(milk,'M21 13V90',7);dot(honey,21,12,7,3);shape(id==='Flag'?red:honey,'M25 15Q43 8 55 18Q71 28 90 18L77 39L90 59Q76 70 56 60Q40 52 25 58Z');star(48,35,13,milk,0);break;
 case 'Palette':shape(milk,'M54 10C-2 2 -7 86 43 90C66 92 44 61 67 62C106 63 91 14 54 10Z');for(let [x,y,c] of [[27,62,red],[26,36,honey],[48,24,sea],[72,38,blue]])dot(c,x,y,9,2);dot(navy,44,49,6);break;
 case 'Tag':shape(honey,'M13 18L55 12L94 51L53 92L13 54Z');dot(navy,29,30,7);line(milk,'M30 29Q0 21 17 10Q31 5 35 17',5);paw(58,54,22,navy);break;
 case 'Breed':dot(sea,50,51,40,4);paw(50,51,36,milk);break;
 case 'Fur':shape(honey,'M13 50L24 15L46 29L72 10L88 49Q86 82 48 89Q10 80 13 50Z');shape(rust,'M31 29L46 30L42 57ZM54 27L70 19L56 52ZM15 48L37 60L16 60ZM83 44L64 59L84 54Z',0);shape(milk,'M22 70Q49 53 78 70Q44 98 22 70',0);break;
 case 'Eye':shape(milk,'M5 51Q50 -13 95 51Q50 112 5 51Z');dot(sea,50,50,24,4);dot(navy,50,50,7,0,20);dot(snow,58,39,7);break;
 case 'Hat':box(steel,25,12,50,63,5);box(red,25,49,50,18,0);box(purple,9,66,82,16,6);star(62,55,15);break;
 case 'Body':shape(blue,'M24 89L34 28Q51 11 67 28L78 89Z');line(honey,'M75 81Q97 66 84 39',12);head(49,39,32,honey);line(navy,'M47 77V87',5);break;
 case 'Outfit':shape(red,'M10 28L38 13Q49 36 62 13L90 28L78 51L69 45V87H31V45L21 51Z');line(honey,'M34 19Q49 46 66 19',6);paw(50,58,18,milk);break;
 case 'Mood':dot(honey,50,50,40,5);line(navy,'M24 44Q32 29 40 44M62 43L75 37M30 60Q51 84 70 60',6);dot(red,22,56,6);dot(red,77,56,6);break;
 case 'Mic':box(sea,32,8,36,55,16);line(sky,'M20 40Q19 74 50 74Q81 74 80 40M50 76V88M34 89H66',7);line(lagoon,'M34 26H47M34 37H44M34 48H47',4);break;
 case 'Language':shape(blue,'M9 10H68V60H39L18 76V60H9Z');line(snow,'M22 49L36 21L49 49M29 39H44',6);shape(sea,'M46 40H93V77H83V92L65 77H46Z');line(navy,'M56 59H81M69 48V69',5);break;
 case 'Mouse':box(sky,22,8,56,83,27);line(navy,'M50 10V47M24 47H76',5);box(red,44,17,12,21,5,3);paw(50,67,16,lagoon);break;
 case 'Save':shape(sea,'M12 11H71L88 27V89H12Z');box(lagoon,28,12,37,26,2,3);box(milk,48,13,10,20,1,0);box(milk,25,51,50,36,3);line(lagoon,'M34 62H65M34 73H58');break;
 case 'Globe':dot(blue,50,50,41,4);dot(sea,50,50,21,4,39);line(milk,'M13 35H87M13 66H87M50 12V88',4);break;
 case 'Invite':box(milk,7,22,86,60,6);shape(honey,'M8 26L49 59L92 26V22H8Z');line(rust,'M13 76L36 56M87 76L64 56');dot(red,72,65,19,3);line(snow,'M62 65H82M72 55V75',6);break;
 case 'Book':shape(rust,'M7 18Q26 10 50 24Q74 10 93 18V84Q74 77 50 91Q26 77 7 84Z');shape(milk,'M12 14Q27 8 50 21Q73 8 88 14V74Q72 68 50 80Q28 68 12 74Z');line(rust,'M50 23V76');star(31,43,14,honey,2);line(steel,'M61 35H79M61 47H79M61 59H76');break;
 case 'Clock':dot(honey,50,50,42,4);dot(navy,50,50,33);line(snow,'M50 25V51L69 62',7);dot(red,50,50,6);break;
 case 'Heart':shape(red,'M50 89L13 50C-8 12 35 1 50 28C65 1 108 12 87 50Z');line(rose,'M18 35Q21 20 34 27',7);break;
 case 'Wind':line(sky,'M11 37H54C84 37 63 4 50 21M19 54H76C96 54 91 29 79 31M37 69H61C84 69 70 93 56 83',8);break;
 case 'Star':star(50,52,43,honey,5);break;
 case 'Trophy':line(honey,'M31 20H11Q10 49 35 50M69 20H89Q90 49 65 50M50 45V81',10);shape(honey,'M21 12H79L72 48Q50 83 28 48Z');star(50,34,14,milk,2);box(rust,25,77,50,12,3,3);break;
 case 'Pause':for(let x of [19,57])box(honey,x,12,24,76,6);break;
 case 'Back':shape(sky,'M6 48L41 12V32Q85 31 90 87Q74 61 41 63V83Z');break;
 case 'Restart':line(sea,'M80 53C81 88 31 100 17 60C4 27 46 0 74 28',12);shape(sea,'M44 38L84 10L90 48Z');break;
 case 'Exit':box(rust,14,9,48,82,4);shape(honey,'M16 11L49 19V84L16 91Z');dot(navy,38,51,4);shape(red,'M53 41H70V25L94 50L70 74V59H53Z');break;
 case 'Warning':shape(honey,'M7 86L50 10L93 86Z');line(navy,'M50 37V57',9);dot(navy,50,72,5);break;
 case 'Target':dot(red,50,50,40,5);dot(milk,50,50,30);dot(red,50,50,21);dot(milk,50,50,10);line(navy,'M50 50L78 22',6);shape(sea,'M70 31V17L84 6V16H95L83 31Z',3);break;
 case 'Pin':shape(red,'M50 93Q16 57 16 39C16 -1 84 -1 84 39Q84 57 50 93Z');dot(milk,50,40,17,3);break;
 case 'Bolt':shape(honey,'M49 8H82L58 41H83L31 94L41 58H17Z');break;
 case 'Shield':shape(blue,'M12 26L50 8L88 26Q86 74 50 91Q14 74 12 26Z');star(50,46,23,milk,3);break;
 case 'Dice':local(50,50,.92,-.22,()=>{box(milk,-38,-38,76,76,12);for(let k of [-22,22])for(let t of [-22,22])dot(red,k,t,8);dot(navy,0,0,8)});break;
 case 'Music':line(rose,'M32 68V27L81 14V61M32 40L81 27',9);dot(rose,21,75,15,0,12);dot(rose,70,66,15,0,12);break;
 case 'Medal':shape(red,'M11 9H37L67 60L45 69Z');shape(blue,'M89 9H63L33 60L55 69Z');dot(honey,50,62,29,4);star(50,62,20,milk,2);break;
 case 'Lock':line(milk,'M28 52V32C28 3 72 3 72 32V52',10);box(honey,14,40,72,48,6);dot(navy,50,59,9);line(navy,'M50 62V75',8);break;
 case 'People':person(68,45,.92,sea);person(34,58,1.05,honey);break;
 case 'Home':shape(milk,'M20 43H80V89H20Z');shape(red,'M6 42L50 7L94 42L86 53L50 28L14 53Z');box(lagoon,40,57,20,31,2,3);break;
 default:throw Error(id);
 }
}

// 64 bases (breed x coat), 6 iris pairs and 11 hats. Same pivot for live swaps.
function face(b,f){
 let c=['','#bc9778','#48455a','#f79740','#fff0d3','#474461','#f9e3be','#fffbf6'][f]||
 ['#bb926f','#f38c33','#ffe5b6','#fffafa','#efa642','#fff2dd','#8495b5','#e69d88'][b];
 let mark=['#644353','#a23e28','#473355','#bd99a2','#592631','#fa802f','#393c61','#c46564'][b];
 if(f)mark=['','#593e44','#25213c','#ac5027','#ed732f','#26243e','#473355','#bab6d0'][f];
 const big=b===1||b===3,ear=[14,6,9,24,16,10,20,6][b];
 for(const d of [-1,1]){
  g.save();g.translate(50,0);g.scale(d,1);
  shape(c,'M13 39L'+(b===7?45:37)+' '+ear+'Q44 37 37 54Z',4);
  shape(rose,'M22 38L34 '+(ear+11)+'L34 44Z',0);
  if(b===1)line(mark,'M30 31L38 8L39 26',3);
  g.restore()
 }
 dot(c,50,59,b===7?32:39,4,big?34:31);
 if(big)for(let d of [-1,1]){g.save();g.translate(50,0);g.scale(d,1);shape(c,'M32 43L46 57L38 59L46 73L25 81L22 62Z',0);g.restore()}
 if(f===6||!f&&b===2){dot(mark,50,60,29,0,22)}
 else if(f===4||!f&&b===5){dot(mark,33,45,15);dot(navy,70,44,13)}
 else if(f===2){shape(milk,'M50 40L38 65L63 65Z',0)}
 else if(!f&&b===4){for(const x of [25,75]){dot(mark,x,45,4);dot(mark,x+4,67,3);dot(mark,x-5,58,4)}}
 else if(b!==3&&b!==7||f===1){shape(mark,'M33 33L42 31L44 45ZM46 30H55L50 46ZM60 32L67 34L56 45Z',0)}
 if(b===7)line(mark,'M38 40Q50 34 62 40M44 44Q50 41 56 44',2);
 for(const d of [-1,1]){
  g.save();g.translate(50,0);g.scale(d,1);
  dot(milk,8,73,11,0,9);
  line(navy,'M17 69L42 65M20 74L44 77',2.4);
  line(navy,'M9 49L22 45',3.3);
  g.restore()
 }
 shape(rose,'M44 66H56L50 72Z',2);line(navy,'M50 72Q44 80 40 75M50 72Q56 80 60 75',2);
}
function eyes(i){
 for(let x of [33,67]){
  dot(navy,x,57,9.7,0,9.3);
  dot([honey,sea,'#ff994a',green,blue,purple][i],x,58,7.3);
  dot(navy,x,57,3.8,0,7);dot(snow,x-3,54,2.4);
 }
}
function hat(i){
 switch(i){
 case 1:dot(red,46,22,25,3,13);box(rust,29,28,44,8,4,2);star(34,22,7);break;
 case 2:shape(honey,'M29 36L24 9L40 21L50 5L61 21L76 9L71 36Z',3);dot(red,50,26,6,2);break;
 case 3:dot(red,50,26,22,3,17);dot(milk,50,9,7,2);box(milk,23,26,54,12,5,3);break;
 case 4:box(steel,30,4,40,31,4);box(purple,30,21,40,9,0,2);box(navy,19,29,62,7,4,2);break;
 case 5:shape(navy,'M23 37L14 17L31 20Q50 -9 69 20L86 17L77 37Z',3);line(honey,'M23 33H77');paw(50,21,11,milk);break;
 case 6:for(let x of [33,50,67])dot(milk,x,x===50?16:21,13,2);box(snow,31,26,38,12,2,2);break;
 case 7:line(green,'M50 32V18');shape(green,'M50 25Q27 30 25 8Q46 6 50 25Q55 6 78 8Q76 30 50 25',2);break;
 case 8:dot(honey,40,16,11,3);dot(navy,40,16,4);line(honey,'M46 23L61 36L68 29',6);break;
 case 9:dot(blue,47,24,23,3,15);box(sky,39,28,41,9,4,2);star(50,20,8);break;
 case 10:box(steel,26,11,48,26,5);box(sky,22,27,56,10,3);line(steel,'M68 20L87 12',7);break;
 case 11:box(purple,31,7,38,28,4);box(rose,22,26,56,11,4,2);star(52,21,12);break;
 }
}
let i=0;
function bake(fn){
 g.resetTransform();g.clearRect(0,0,384,384);g.save();g.scale(3.84,3.84);
 g.lineWidth=4;g.lineJoin=g.lineCap='round';fn();g.restore();
 dest.imageSmoothingQuality='high';
 dest.drawImage(slot,(i%16)*128,Math.floor(i/16)*128,128,128);i++;
}
for(const id of icons)bake(()=>emblem(id));
for(let breed=0;breed<8;breed++)for(let fur=0;fur<8;fur++)bake(()=>face(breed,fur));
for(let k=0;k<6;k++)bake(()=>eyes(k));
for(let k=1;k<=11;k++)bake(()=>hat(k));
if(i!==127)throw Error('check ClawHUD.h and icon indices');
const pixels=Buffer.from(dest.getImageData(0,0,2048,1024).data);
for(let j=0;j<pixels.length;j+=4){const red=pixels[j];pixels[j]=pixels[j+2];pixels[j+2]=red}
fs.writeFileSync(path.join(__dirname,'../runtime/Showcase/helm.bgra'),pixels);
if(process.argv[2])fs.writeFileSync(process.argv[2],atlas.toBuffer('image/png'));
console.log(i+' layers, '+pixels.length+' bytes');
