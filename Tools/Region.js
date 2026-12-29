// Compiled into levels.js by Sync-Core. The six colours start with the surface swatches,
// then come sky, horizon, distance fog, water, key, upper bounce and lower bounce.
// All load-bearing shapes go through stage's destructible field. The distant models
// are deliberately outside the arena. Never use visual detail to decide footing.
const region = CT.region = {
  hirnsdorf: {
    name:'Hirnsdorf', theme:'backyard', blurb:'Schweinehof mit Futtergasse, Trögen und zwei Heuböden.',
    colors:'87713f c39054 e4b755 a24631 79a34f 60392e 559cd6 fddf95 e5be86 699b84 ffe2a6 a2c1dc d38255',
    haze:[1010,3920], sun:[-.51,.55,-.67],
    build({deck,oval,ramp,prop}){
      // A low cart track between two farrowing sheds. Ramps reach the hay lofts
      // from either end. The middle of each loft is open underneath.
      deck(800,800,159,683,119,1,0,85);
      for(const s of [-1,1]){
        const x=800+424*s;
        deck(x,800,219,590,158,4,0,92);
        deck(x,800,190,340,160,1,0,30);
        deck(x,800,161,96,243,5,215,8);
        for(const t of [-1,1]){
          const z=800+t*412;
          deck(x,800+t*90,160,13,215,3,121,6);
          ramp(x,800+t*308,160,x,800+t*86,243,68,1);
          // Crossings at each end of the pigsty and a short ford in the middle.
          ramp(x-110*s,z,158,800+94*s,z,119,81,1);
          oval(800+85*s,800+538*t,130,114,124,4);
          deck(x+68*s,z+58*t,80,74,201,2,130,12);
          deck(x+93*s,z+72*t,54,46,239,2,181,9);
          // Low trough with two raised lips. Open ends allow a cat to run through it.
          deck(800+s*87,800+224*t,41,98,132,5,90,9);
          for(const k of [-1,1])deck(800+s*87+36*k,800+224*t,9,97,146,1,109,6);
        }
        ramp(800+233*s,800,157,800+107*s,800,119,65,1);
      }
      for(const s of [-1,1]){
        prop('food',800+424*s,800,27,51);
        for(const t of [-1,1]){
          prop('barrel',800+329*s,800+t*501,24,46);
          prop('food',800+542*s,800+t*247,30,54);
          prop('barrel',800+95*s,800+t*502,23,44);
        }
      }
    }
  },
  graz: {
    name:'Graz', theme:'rooftops', blurb:'Vom Schlossberg über die Murinsel in die roten Dächer der Altstadt.',
    colors:'d2a375 ac4c36 58896d b3cec6 3a757c 804336 456899 ffac72 c69a8c 337981 ffc699 aeb0db d08464',
    haze:[935,3920], sun:[.66,.44,-.58],
    build({deck,oval,ramp,prop}){
      // Two banks at different elevations. The island is the low, exposed shortcut.
      oval(791,800,119,229,125,4);
      oval(791,800,93,207,137,3,108);
      oval(791,800,59,116,146,4,115);
      for(const s of [-1,1]){
        const x=800+s*441;
        deck(x,800,186,618,154,0,0,48);
        deck(x-158*s,800,48,610,159,3,128,24);
        for(const t of [-1,1]){
          const z=800+t*436;
          deck(x+56*s,z,175,145,192,1,130,24);
          deck(x+56*s,z,170,43,207,5,174,16);
          ramp(x-146*s,z,159,x-52*s,z,207,53,1);
          ramp(x+56*s,z-t*177,154,x+56*s,z-t*63,192,55,0);
          // The two bridges shear differently when hit because their centres rise.
          ramp(x-s*183,z,159,800,z,188,51,3);
          oval(x-s*168,z,67,68,163,0);
        }
      }
      for(const t of [-1,1]){
        ramp(608,800+t*98,158,761,800+t*112,137,44,4);
        ramp(845,800+t*97,137,1040,800+t*86,159,44,4);
      }
      // Schlossberg terraces on the west, a low blue oval roof on the other bank.
      oval(295,800,190,245,190,2);
      oval(282,800,148,185,225,2);
      oval(266,800,92,116,264,0);
      oval(1288,800,176,160,182,4);
      oval(1288,800,135,125,208,3);
      for(const t of [-1,1]){
        ramp(433,800+t*263,154,352,800+t*165,190,43,2);
        ramp(352,800+t*165,190,279,800+t*94,235,43,2);
        ramp(278,800+t*99,235,264,800,264,37,0);
        ramp(1143,800+t*187,154,1250,800+t*64,208,52,4);
        prop('vase',380,800+t*56,21,54);
        prop('barrel',1239,800+t*67,22,44);
        prop('bottle',790,800+t*147,17,50);
        for(const s of [-1,1]){
          prop('barrel',800+s*522,800+t*512,25,48);
          prop('vase',800+s*275,800+t*337,19,53);
        }
      }
    }
  },
  schloss: {
    name:'Schloss', theme:'harbor', blurb:'Vier Bastionen, ein Wassergraben und ein umkämpfter Innenhof.',
    colors:'928789 e3bc8c 305c65 a53a4c c1924c 668c5c 443d78 ea9184 a87f94 376773 ffc594 8796cb b4644e',
    haze:[1070,4310], sun:[-.45,.47,.76],
    build({deck,oval,ramp,prop}){
      deck(800,800,296,296,139,1,0,89);
      oval(800,800,155,155,148,4);
      oval(800,800,123,123,155,2);
      oval(800,800,83,83,161,1);
      for(const s of [-1,1])for(const t of [-1,1]){
        const x=800+s*474,z=800+t*474;
        oval(x,z,173,173,204,0);
        oval(x,z,184,184,219,1,184);
        oval(x,z,134,134,222,2,207);
        for(let i=0;i<12;i++){
          if(i%3===0)continue;
          const a=i*Math.PI/6;
          deck(x+149*Math.cos(a),z+149*Math.sin(a),20,20,255,1,202,5);
        }
        oval(800+s*218,800+t*218,75,75,151,5);
        // Diagonal drawbridge to each tower.
        ramp(800+s*224,800+t*224,153,800+s*390,800+t*390,221,41,4);
      }
      for(const s of [-1,1])for(const side of [0,1]){
        const xy=(u,r)=>side?[800+u,800+s*r]:[800+s*r,800+u];
        const wall=(u,r,w,d,...a)=>deck(...xy(u,r),side?w:d,side?d:w,...a);
        wall(0,489,358,74,185,0);
        wall(0,489,352,81,197,1,162);
        wall(0,513,81,80,211,4,166);
        for(const t of [-1,1]){
          ramp(...xy(274*t,474),197,...xy(376*t,474),222,52,1);
          wall(t*165,549,78,17,221,0,177,6);
          wall(t*173,263,51,24,182,3,118,9);
        }
        // A lower approach can be blown away independently of the parapet.
        ramp(...xy(0,215),139,...xy(0,417),197,48,4);
        prop('barrel',...xy(189,472),25,48);
        prop('vase',...xy(-168,168),25,59);
        prop('barrel',...xy(-359,514),22,42);
      }
    }
  },
  weedshop: {
    name:'Weed Shop', theme:'kitchen', blurb:'Zwischen Neonregalen und Pflanzkübeln zur Kasse auf dem Tresen.',
    colors:'3e3852 b17149 d3a880 14746a 709341 d34f80 242142 854390 674874 2a696d ffc6a8 7ec4c2 c45b91',
    haze:[810,3010], sun:[.45,.76,-.45],
    build({deck,oval,ramp,prop}){
      // A shop counter with a break in the middle, surrounded by four planting benches.
      for(const s of [-1,1]){
        deck(800,800+499*s,606,106,132,0,0,42);
        deck(800+547*s,800,77,492,131,0);
        deck(800,800+s*229,143,169,193,1);
        deck(800,800+s*229,157,176,205,2,169);
        deck(800,800+s*258,101,68,216,3,191);
        ramp(800,800+s*511,132,800,800+s*356,205,73,3);
        ramp(800+547*s,800,131,800+379*s,800,166,68,1);
        ramp(800+379*s,800,166,800+135*s,800,105,66,2);
        for(const t of [-1,1]){
          const x=800+s*359,z=800+t*223;
          deck(x,z,123,146,173,3,0,32);
          deck(x,z,110,135,187,4,152,34);
          deck(x+78*s,z,37,110,201,1,163);
          ramp(x,800+t*414,132,x,800+t*327,187,51,1);
          ramp(x,800+t*92,187,x,800,166,55,1);
          ramp(x-s*54,z,187,800+s*115,z,206,47,2);
          deck(800+537*s,800+t*332,57,79,181,5,73);
        }
      }
      oval(800,800,147,115,106,5);
      oval(800,800,100,103,114,3);
      for(const s of [-1,1]){
        prop('bottle',800+96*s,800+144*s,18,74);
        for(const t of [-1,1]){
          prop('vase',800+s*419,800+t*238,30,84);
          prop('vase',800+s*300,800+t*149,25,72);
          prop('bottle',800+s*218,800+t*492,20,69);
          prop('barrel',800+s*545,800+t*109,22,43);
        }
      }
    }
  }
};
