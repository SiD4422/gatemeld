/* codepanel.js — Code Panel, Truth Table Export (CSV/LaTeX) & Circuit Validator for GateMeld (by Nodexi)
   =============================================================================================================
   Panel modes selectable at the top of the right panel:
     1. Truth Table — live truth table + Copy CSV / Copy LaTeX
     2. Code        — JSON / Python / C / C++ / JavaScript / Arduino / Verilog / SystemVerilog / VHDL
     3. Validate    — Circuit validation & error highlighting
     4. Inspect     — Live gate & pin inspection
   ============================================================================================================= */

window.CodePanel = (function () {
  var currentLang  = 'json';
  var currentPanel = 'code'; // 'code' | 'validate'

  // exposed so canvas.js drawGate() can highlight errored gates
  window._validationErrors = {}; // { gateId: [{severity, msg}] }

  // ================================================================
  //  SIGNAL / NAME HELPERS
  // ================================================================
  function escHtml(s){return String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');}

  // ================================================================
  //  CODE GENERATORS
  // ================================================================
  function genJSON(gs,cs,nid){
    return JSON.stringify({nextId:nid,
      gates:gs.map(function(g){var o={id:g.id,type:g.type,x:Math.round(g.x),y:Math.round(g.y)};if(g.label)o.label=g.label;if(g.type==='INPUT')o.value=g.value||0;if(g.type==='T_FF'&&g.fallingEdge)o.fallingEdge=true;return o;}),
      connections:cs.map(function(c){var o={fromId:c.fromId,toId:c.toId};if(c.fromPin)o.fromPin=c.fromPin;if(c.toPin)o.toPin=c.toPin;return o;})
    },null,2);
  }

  // Python / C / C++ / Verilog / VHDL generation lives in codegen.js (pure functions, verified by tests/codegen.exec.test.js).
  var lastExport=null;   // result of the last NXCodegen.generate() call: {ok, code, unsupported, ports}

  function generate(lang){
    var gs=(typeof gates!=='undefined')?gates:[];
    var cs=(typeof connections!=='undefined')?connections:[];
    var n=(typeof nextId!=='undefined')?nextId:1;
          if(typeof NXCodegen!=='undefined' && NXCodegen.LANG_NAMES[lang]){
        lastExport=NXCodegen.generate(lang,gs,cs);
        return lastExport.code;
      }
      lastExport=null;
      return genJSON(gs,cs,n);
  }

  // ================================================================
  //  VALIDATION ENGINE
  // ================================================================
  function runValidation(){
    var gs  = (typeof gates!=='undefined') ? gates : [];
    var cs  = (typeof connections!=='undefined') ? connections : [];
    // Try every possible way GATE_DEFS might be exposed
    var defs = (typeof GATE_DEFS !== 'undefined') ? GATE_DEFS
             : (window.GATE_DEFS)                 ? window.GATE_DEFS
             : null;

    var issues = [];
    var errorMap = {};

    function addIssue(severity, gateId, msg){
      issues.push({severity:severity, gateId:gateId, msg:msg});
      if(gateId !== null){
        if(!errorMap[gateId]) errorMap[gateId]=[];
        errorMap[gateId].push({severity:severity, msg:msg});
      }
    }

    if(!gs.length){
      window._validationErrors={};
      if(typeof render==='function') render();
      renderValidation([{severity:'info',gateId:null,msg:'Canvas is empty — add gates to validate.'}]);
      return;
    }

    // Known gate types and their input counts (fallback if GATE_DEFS unavailable)
    var KNOWN_INPUTS = {
      'INPUT':0,'CLOCK':0,'OUTPUT':1,'LED':1,
      'AND':2,'OR':2,'NOT':1,'NAND':2,'NOR':2,'XOR':2,'XNOR':2,'BUFFER':1,
      'AND3':3,'OR3':3,'AND4':4,'OR4':4,'NAND3':3,'NOR3':3,
      'SR_FF':2,'D_FF':2,'JK_FF':3,'T_FF':2,
      'MUX2':3,'MUX4':6,'DEMUX2':2,'DEMUX4':3,'DEC2':2,'DEC3':3,
      'ENC4':4,'PRIO4':4,'BIN2HEX':4,'SEG7':4,'COMP1':2,'COMP2':4,
      'HADD':2,'FADD':3,'ADD2':5,'SUB2':5,'ALU1':5,'PAR4':4
    };

    function getInputCount(type){
      if(defs && defs[type]) return defs[type].inputs || 0;
      return (KNOWN_INPUTS[type] !== undefined) ? KNOWN_INPUTS[type] : -1;
    }
    function isKnownType(type){
      if(defs && defs[type]) return true;
      return KNOWN_INPUTS[type] !== undefined;
    }

    // Connection lookup maps
    var connsByTo   = {}; // "toId_toPin" → connection
    var connsByFrom = {}; // fromId → [connections]
    cs.forEach(function(c){
      connsByTo[c.toId+'_'+(c.toPin||0)] = c;
      if(!connsByFrom[c.fromId]) connsByFrom[c.fromId]=[];
      connsByFrom[c.fromId].push(c);
    });

    var inputs  = gs.filter(function(g){return g.type==='INPUT'||g.type==='CLOCK';});
    var outputs = gs.filter(function(g){return g.type==='OUTPUT'||g.type==='LED';});

    // 1. No inputs / outputs
    if(!inputs.length)  addIssue('warning',null,'No INPUT or CLOCK gates — circuit has no stimulus.');
    if(!outputs.length) addIssue('warning',null,'No OUTPUT or LED gates — circuit produces no visible result.');

    // 2. Per-gate pin checks
    gs.forEach(function(g){
      if(!isKnownType(g.type)){
        addIssue('error',g.id,'Unknown gate type "'+g.type+'".');
        return;
      }
      var lbl = g.label ? '"'+g.label+'"' : g.type+' #'+g.id;
      var numInputs = getInputCount(g.type);

      // Floating input pins
      if(!['INPUT','CLOCK'].includes(g.type)){
        for(var pin=0; pin<numInputs; pin++){
          if(!connsByTo[g.id+'_'+pin]){
            addIssue('error', g.id,
              lbl+' — input pin '+(pin+1)+'/'+numInputs+' is floating (not connected).');
          }
        }
      }

      // Output drives nothing
      if(!['OUTPUT','LED'].includes(g.type)){
        if(!(connsByFrom[g.id]||[]).length){
          addIssue('warning',g.id, lbl+' — output pin drives nothing.');
        }
      }

      // OUTPUT/LED has no driver
      if(g.type==='OUTPUT'||g.type==='LED'){
        if(!connsByTo[g.id+'_0']){
          addIssue('error',g.id, lbl+' — '+g.type+' has no input connected.');
        }
      }

      // INPUT/CLOCK drives nothing
      if(g.type==='INPUT'||g.type==='CLOCK'){
        if(!(connsByFrom[g.id]||[]).length){
          addIssue('warning',g.id, lbl+' — '+g.type+' is placed but not wired to anything.');
        }
      }
    });

    // 3. Duplicate labels
    var labelMap={};
    inputs.forEach(function(g){
      var lbl=(g.label||'').trim().toLowerCase();
      if(!lbl) return;
      if(labelMap[lbl]) addIssue('warning',g.id,'Label "'+g.label+'" is duplicated (also on gate #'+labelMap[lbl]+').');
      else labelMap[lbl]=g.id;
    });

    // 4. Self-loops
    cs.forEach(function(c){
      if(c.fromId===c.toId){
        var g=gs.find(function(x){return x.id===c.fromId;});
        addIssue('error',c.fromId,(g?g.type:'Gate')+' #'+c.fromId+' has a wire looped back to itself.');
      }
    });

    // 5. Combinational cycle detection (Kahn's algorithm)
    // Wires INTO a flip-flop are skipped (feedback through a flip-flop is legitimate sequential logic); duplicate wires between
    // the same two gates (e.g. a NAND with both inputs tied together) are counted once.
    var FFT=['SR_FF','D_FF','JK_FF','T_FF'];
    var byId={}; gs.forEach(function(g){byId[g.id]=g;});
    var inDeg={}, adj={}, seenE={};
    gs.forEach(function(g){inDeg[g.id]=0; adj[g.id]=[];});
    cs.forEach(function(c){
      var to=byId[c.toId]; if(!to||!byId[c.fromId]) return;
      if(FFT.indexOf(to.type)!==-1) return;
      var k=c.fromId+'>'+c.toId; if(seenE[k]) return; seenE[k]=1;
      adj[c.fromId].push(c.toId); inDeg[c.toId]++;
    });
    var queue=gs.filter(function(g){return inDeg[g.id]===0;}).map(function(g){return g.id;});
    var visited=0;
    while(queue.length){
      var cur=queue.shift(); visited++;
      adj[cur].forEach(function(nb){inDeg[nb]--;if(inDeg[nb]===0)queue.push(nb);});
    }
    if(visited<gs.length){
      gs.forEach(function(g){
        if(inDeg[g.id]>0) addIssue('error',g.id,(g.label||g.type+' #'+g.id)+' is part of a combinational loop (cycle).');
      });
    }

    // 6. Completely isolated gate
    gs.forEach(function(g){
      if(['INPUT','OUTPUT','LED','CLOCK'].includes(g.type)) return;
      var linked=cs.some(function(c){return c.fromId===g.id||c.toId===g.id;});
      if(!linked) addIssue('info',g.id,g.type+' #'+g.id+' is completely isolated — no connections at all.');
    });

    window._validationErrors = errorMap;
    if(typeof render==='function') render();
    renderValidation(issues);
  }

  // ── Render issue list in the validator panel ──────────────────────
  function renderValidation(issues){
    var wrap=document.getElementById('vld-body');
    var sb=document.getElementById('vld-summary');
    if(!wrap) return;

    var errors  =issues.filter(function(i){return i.severity==='error';});
    var warnings=issues.filter(function(i){return i.severity==='warning';});
    var infos   =issues.filter(function(i){return i.severity==='info';});

    // Summary strip
    if(sb){
      if(!errors.length&&!warnings.length){
        sb.innerHTML='<span class="vld-ok">✔ No errors or warnings</span>';
        sb.className='vld-summary ok';
      } else if(errors.length){
        sb.innerHTML='<span class="vld-err-count">✖ '+errors.length+' error'+(errors.length!==1?'s':'')+
          '</span><span class="vld-warn-count">  ⚠ '+warnings.length+' warning'+(warnings.length!==1?'s':'')+
          '</span>';
        sb.className='vld-summary has-errors';
      } else {
        sb.innerHTML='<span class="vld-warn-count">⚠ '+warnings.length+' warning'+(warnings.length!==1?'s':'')+
          '</span>';
        sb.className='vld-summary has-warnings';
      }
    }

    var html='';
    [{list:errors,icon:'✖',cls:'err',label:'Errors'},
     {list:warnings,icon:'⚠',cls:'warn',label:'Warnings'},
     {list:infos,icon:'ℹ',cls:'info',label:'Info'}
    ].forEach(function(group){
      if(!group.list.length) return;
      html+='<div class="vld-group-label '+group.cls+'">'+group.icon+' '+group.label+'</div>';
      group.list.forEach(function(issue){
        var chip='';
        if(issue.gateId!==null){
          var gs2=(typeof gates!=='undefined')?gates:[];
          var g2=gs2.find(function(x){return x.id===issue.gateId;});
          chip=g2?'<span class="vld-gate-chip">'+escHtml(g2.label||g2.type)+' #'+g2.id+'</span>':'';
        }
        html+='<div class="vld-item '+group.cls+'" data-gid="'+(issue.gateId||'')+'">'+
          '<span class="vld-icon '+group.cls+'">'+group.icon+'</span>'+
          '<div class="vld-text">'+chip+
          '<span class="vld-msg">'+escHtml(issue.msg)+'</span></div></div>';
      });
    });
    wrap.innerHTML=html;

    // Click to select + pan to gate
    wrap.querySelectorAll('.vld-item[data-gid]').forEach(function(el){
      var gid=parseInt(el.getAttribute('data-gid'));
      if(!gid) return;
      el.addEventListener('click',function(){
        var gs2=(typeof gates!=='undefined')?gates:[];
        var g2=gs2.find(function(x){return x.id===gid;});
        if(!g2) return;
        selected=gid;   /* app.js's global let; window.selected would be a different variable */
        var mc=document.getElementById('main-canvas');
        if(mc&&typeof view!=='undefined'&&typeof GATE_DEFS!=='undefined'){ var def=GATE_DEFS[g2.type]; view.panX=mc.clientWidth/2-(g2.x+def.w/2)*view.zoom; view.panY=mc.clientHeight/2-(g2.y+def.h/2)*view.zoom;
        }
        if(typeof simulate==='function') simulate();
        if(typeof render==='function') render();
        if(typeof updateProps==='function') updateProps();
        wrap.querySelectorAll('.vld-item').forEach(function(e){e.classList.remove('selected');});
        el.classList.add('selected');
      });
    });
  }

  // ================================================================
  //  GATE TRUTH TABLE (shown in bottom half of Truth tab when gate selected)
  // ================================================================
  function runGateTruthTable() {
    var wrap  = document.getElementById('tt-gate-wrap');
    var body  = document.getElementById('tt-gate-body');
    var title = document.getElementById('tt-gate-title');
    if (!wrap || !body) return;

    var sel = (typeof selected !== 'undefined') ? selected : null;
    var gs  = (typeof gates    !== 'undefined') ? gates    : [];
    var g   = sel ? gs.find(function(x){ return x.id === sel; }) : null;

    // Only show for gates that have a meaningful truth table
    var hasTable = g && typeof buildTruthTable === 'function' && buildTruthTable(g.type);
    if (!hasTable) {
      wrap.style.display = 'none';
      return;
    }

    wrap.style.display = 'flex';
    var def = (typeof GATE_DEFS !== 'undefined') ? GATE_DEFS[g.type] : null;
    var lbl = (def ? def.label : g.type) || g.type;
    if (title) title.textContent = lbl + ' — ' + g.type + ' #' + g.id;

    // Build gate truth table HTML
    var rows = buildTruthTable(g.type);
    if (!rows || !rows.length) { body.innerHTML = '<div class="tt-empty">No truth table for this gate.</div>'; return; }

    var n = rows[0].ins.length;
    var m = rows[0].outs.length;

    // Input pin labels per gate type
    var inLabels = {
      'NOT':['A'], 'BUFFER':['A'],
      'AND':['A','B'],'OR':['A','B'],'NAND':['A','B'],'NOR':['A','B'],'XOR':['A','B'],'XNOR':['A','B'],
      'AND3':['A','B','C'],'OR3':['A','B','C'],'NAND3':['A','B','C'],'NOR3':['A','B','C'],
      'AND4':['A','B','C','D'],'OR4':['A','B','C','D'],
      'DEMUX2':['In','S'],'DEMUX4':['In','S0','S1'],
      'BIN2HEX':['B0','B1','B2','B3'],'SEG7':['B0','B1','B2','B3'],
      'HADD':['A','B'],'FADD':['A','B','Ci'],
      'ADD2':['A0','A1','B0','B1','Ci'],'SUB2':['A0','A1','B0','B1','Bi'],
      'ALU1':['A','B','Ci','S0','S1'],'PAR4':['D0','D1','D2','D3'],
      'COMP1':['A','B'],'COMP2':['A0','A1','B0','B1'],
      'SR_FF':['S','R','CLK'],'D_FF':['D','CLK'],'JK_FF':['J','K','CLK'],'T_FF':['T','CLK'],
    };
    var outLabels = {
      'HADD':['S','C'],'FADD':['S','Co'],
      'ADD2':['S0','S1','Co'],'SUB2':['D0','D1','Bo'],'ALU1':['F','Co'],'PAR4':['Pe','Po'],
      'COMP1':['>','=','<'],'COMP2':['>','=','<'],
      'SEG7':['a','b','c','d','e','f','g'],
      'SR_FF':['Q','Q\''],'D_FF':['Q','Q\''],'JK_FF':['Q','Q\''],'T_FF':['Q','Q\''],
    };
    var iLbls = (def && def._inLabels) || inLabels[g.type]  || Array.from({length:n},function(_,i){return String.fromCharCode(65+i);});
    var oLbls = (def && def._outLabels) || outLabels[g.type] || (m===1?['Out']:Array.from({length:m},function(_,i){return 'Y'+i;}));

    // Current live input values for highlight
    var sv = (typeof sigVals !== 'undefined') ? sigVals : {};
    var cs = (typeof connections !== 'undefined') ? connections : [];
    var liveIns = Array.from({length:n}, function(_,i){
      var conn = cs.find(function(c){ return c.toId===g.id && c.toPin===i; });
      return conn ? (sv[conn.fromId]?.[conn.fromPin||0]??0) : 0;
    });
    var liveMask = liveIns.reduce(function(acc,v,i){return acc|(v<<(n-1-i));},0);

    var html = '<table class="tt-tbl"><thead><tr>';
    iLbls.forEach(function(l){ html += '<th>'+escHtml(l)+'</th>'; });
    oLbls.forEach(function(l){ html += '<th class="tt-out">'+escHtml(l)+'</th>'; });
    html += '</tr></thead><tbody>';

    rows.forEach(function(row, mask){
      var isLive = (mask === liveMask);
      html += '<tr class="tt-row '+(isLive?'tt-live tt-row-hi':'')+ '">';
      row.ins.forEach(function(v){  html += '<td class="'+(v?'tt-v1':'tt-v0')+'">'+v+'</td>'; });
      row.outs.forEach(function(v){ html += '<td class="tt-out-v '+(v?'tt-v1':'tt-v0')+'">'+v+'</td>'; });
      html += '</tr>';
    });
    html += '</tbody></table>';
    body.innerHTML = html;
  }

  // ================================================================
  //  TRUTH TABLE ENGINE
  // ================================================================
  var _ttRunning = false;  // re-entrancy guard
  var _ttDebounce = null;  // debounce timer for auto mode
  var _lastTruthTable = null; // { headers: [], inputCount: number, rows: [][] } for CSV / LaTeX export

  function escTex(s){
    return String(s).replace(/\\/g,'\\textbackslash{}').replace(/([&%$#_{}])/g,'\\$1').replace(/~/g,'\\textasciitilde{}').replace(/\^/g,'\\textasciicircum{}');
  }
  function copyTruthTable(fmt){
    if(!_lastTruthTable||!_lastTruthTable.rows.length){ setStatus('warn','No truth table to export'); return; }
    var d=_lastTruthTable, out='';
    if(fmt==='csv'){
      var q=function(v){ var s=String(v); return /[,"\n]/.test(s)?'"'+s.replace(/"/g,'""')+'"':s; };
      out=[d.headers.map(q).join(',')].concat(d.rows.map(function(r){ return r.join(','); })).join('\n');
    } else {
      var colSpec=Array(d.inputCount).fill('c').join('')+'|'+Array(d.headers.length-d.inputCount).fill('c').join('');
      out=['\\begin{tabular}{'+colSpec+'}','  \\hline','  '+d.headers.map(escTex).join(' & ')+' \\\\','  \\hline']
        .concat(d.rows.map(function(r){ return '  '+r.join(' & ')+' \\\\'; }))
        .concat(['  \\hline','\\end{tabular}']).join('\n');
    }
    var done=function(){
      var b=document.getElementById(fmt==='csv'?'tt-csv-btn':'tt-tex-btn');
      if(b){ var prev=b.textContent; b.textContent='Copied!'; setTimeout(function(){ b.textContent=prev; }, 1400); }
    };
    if(navigator.clipboard&&navigator.clipboard.writeText){
      navigator.clipboard.writeText(out).then(done,function(){ setStatus('error','Copy failed'); });
    } else {
      var ta=document.createElement('textarea'); ta.value=out; ta.style.position='fixed'; ta.style.opacity='0';
      document.body.appendChild(ta); ta.select(); try{ document.execCommand('copy'); done(); }catch(_){} ta.remove();
    }
  }

  function runTruthTable(){
    // Prevent re-entrant calls (simulate/render triggering push → runTruthTable again)
    if(_ttRunning) return;
    _ttRunning = true;

    var wrap=document.getElementById('tt-panel-body');
    if(!wrap){ _ttRunning=false; return; }
    var gs=(typeof gates!=='undefined')?gates:[];
    var cs=(typeof connections!=='undefined')?connections:[];

    var inputs =gs.filter(function(g){return g.type==='INPUT'||g.type==='CLOCK';});
    var outputs=gs.filter(function(g){return g.type==='OUTPUT'||g.type==='LED';});

    if(!inputs.length||!outputs.length){
      _lastTruthTable=null;
      wrap.innerHTML='<div class="tt-empty">Add INPUT and OUTPUT gates<br>to generate truth table.</div>';
      _ttRunning=false; return;
    }
    if(inputs.length>5){
      _lastTruthTable=null;
      wrap.innerHTML='<div class="tt-empty">Too many inputs (max 5)<br>for truth table display.</div>';
      _ttRunning=false; return;
    }

    var n=inputs.length, rows=1<<n;
    var ttHeaders=inputs.map(function(g){return g.label||'IN';}).concat(outputs.map(function(g){return g.label||'OUT';}));
    var ttDataRows=[];
    // Save current live input values
    var saved=inputs.map(function(g){return g.type==='CLOCK' ? (g.clockVal??0) : (g.value??0);});
    // Which row matches current live state
    var liveRow=saved.reduce(function(acc,v,i){return acc|(v<<(n-1-i));},0);

    var html='<table class="tt-tbl"><thead><tr>';
    html+='<th class="tt-idx">#</th>';
    inputs.forEach(function(g){html+='<th>'+escHtml(g.label||'IN')+'</th>';});
    outputs.forEach(function(g){html+='<th class="tt-out">'+escHtml(g.label||'OUT')+'</th>';});
    html+='</tr></thead><tbody>';

    // Save current state of ALL components to evaluate each row independently from current live state
    var stateSnapshot = gs.map(function(g){
      return { q: g.q, nq: g.nq, prevClk: g.prevClk, clockVal: g.clockVal };
    });

    for(var mask=0;mask<rows;mask++){
      // Restore state
      gs.forEach(function(g, i){
        if (stateSnapshot[i].q !== undefined) g.q = stateSnapshot[i].q;
        if (stateSnapshot[i].nq !== undefined) g.nq = stateSnapshot[i].nq;
        if (stateSnapshot[i].prevClk !== undefined) g.prevClk = stateSnapshot[i].prevClk;
        if (stateSnapshot[i].clockVal !== undefined) g.clockVal = stateSnapshot[i].clockVal;
      });

      var inVals=Array.from({length:n},function(_,b){return (mask>>(n-1-b))&1;});
      
      // Step 1: Pre-evaluate with CLOCK = 0 to establish baseline prevClk state
      inputs.forEach(function(g,i){
        if(g.type==='CLOCK') { g.value=0; g.clockVal=0; }
        else { g.value=inVals[i]; }
      });
      if(typeof simulateCircuit==='function') simulateCircuit(gs,cs);

      // Step 2: Apply actual CLOCK values (0 or 1) and simulate to trigger edges
      inputs.forEach(function(g,i){
        g.value=inVals[i];
        if(g.type==='CLOCK') g.clockVal=inVals[i];
      });
      var sv=(typeof simulateCircuit==='function')?simulateCircuit(gs,cs):{};
      var outVals=outputs.map(function(g){return sv['in_'+g.id]??0;});
      ttDataRows.push(inVals.concat(outVals));
      var isLive=(mask===liveRow);
      var allHi=outVals.every(function(v){return v===1;});
      html+='<tr class="tt-row '+(allHi?'tt-row-hi':'tt-row-lo')+(isLive?' tt-live':'')
           +'" data-mask="'+mask+'" style="cursor:pointer" title="Click to apply these inputs">';
      html+='<td class="tt-idx-val">'+(isLive?'▶':mask)+'</td>';
      inVals.forEach(function(v){html+='<td class="'+(v?'tt-v1':'tt-v0')+'">'+v+'</td>';});
      outVals.forEach(function(v){html+='<td class="tt-out-v '+(v?'tt-v1':'tt-v0')+'">'+v+'</td>';});
      html+='</tr>';
    }
    html+='</tbody></table>';
    wrap.innerHTML=html;
    _lastTruthTable={headers:ttHeaders,inputCount:n,rows:ttDataRows};

    // Put every flip-flop / clock back exactly as it was (the row loop mutates q, nq, prevClk)
    gs.forEach(function(g,i){
      if (stateSnapshot[i].q !== undefined) g.q = stateSnapshot[i].q;
      if (stateSnapshot[i].nq !== undefined) g.nq = stateSnapshot[i].nq;
      if (stateSnapshot[i].prevClk !== undefined) g.prevClk = stateSnapshot[i].prevClk;
      if (stateSnapshot[i].clockVal !== undefined) g.clockVal = stateSnapshot[i].clockVal;
    });
    // Restore original input values WITHOUT calling simulate/render
    // (those would trigger push() → runTruthTable() infinite loop)
    inputs.forEach(function(g,i){
      g.value=saved[i];
      if(g.type==='CLOCK') g.clockVal=saved[i];
    });

    // Release guard before attaching listeners
    _ttRunning=false;

    // Wire up row clicks — apply input values live to canvas
    wrap.querySelectorAll('tr.tt-row').forEach(function(row){
      row.addEventListener('click',function(){
        var mask=parseInt(row.getAttribute('data-mask'));
        var gs2=(typeof gates!=='undefined')?gates:[];
        var inp=gs2.filter(function(g){return g.type==='INPUT'||g.type==='CLOCK';});
        if(!inp.length) return;
        var nn=inp.length;
        inp.forEach(function(g,i){
          var v = (mask>>(nn-1-i))&1;
          g.value=v;
          if(g.type==='CLOCK') g.clockVal=v;
        });
        // simulate+render WITHOUT going through push() to avoid loop
        if(typeof simulate==='function') simulate();
        if(typeof render==='function') render();
        if(typeof updateProps==='function') updateProps();
        // Update live indicator only — re-run table directly (guard ensures no loop)
        runTruthTable();
      });
    });
  }

  // ================================================================
  //  INSPECTOR
  // ================================================================
  function renderInspector() {
    var circSec = document.getElementById('insp-circuit-sec');
    var gateSec = document.getElementById('insp-gate-sec');
    var hint    = document.getElementById('insp-hint');
    if (!circSec || !gateSec) return;

    var gs  = (typeof gates       !== 'undefined') ? gates       : [];
    var cs  = (typeof connections !== 'undefined') ? connections : [];
    var sv  = (typeof sigVals     !== 'undefined') ? sigVals     : {};
    var sel = (typeof selected    !== 'undefined') ? selected    : null;

    // ── Circuit Summary ──────────────────────────────────────────
    var cats = {io:0, basic:0, multi:0, ff:0, msi:0};
    var clocks=0, inputs=0, outputs=0;
    gs.forEach(function(g){
      var def = (typeof GATE_DEFS!=='undefined') ? GATE_DEFS[g.type] : null;
      if (def && cats[def.cat] !== undefined) cats[def.cat]++;
      if (g.type==='CLOCK')  clocks++;
      if (g.type==='INPUT')  inputs++;
      if (g.type==='OUTPUT' || g.type==='LED') outputs++;
    });

    var catChips = '';
    var catMeta = {io:'IO',basic:'Gates',multi:'Multi',ff:'FF',msi:'MSI'};
    Object.keys(cats).forEach(function(k){
      if(cats[k]>0) catChips += '<span class="insp-cat-chip '+k+'">'+catMeta[k]+' ×'+cats[k]+'</span>';
    });

    // ── Gates Used breakdown (only logic gates: basic + multi) ──
    var gateTypeCounts = {};
    gs.forEach(function(g) {
      var def = (typeof GATE_DEFS !== 'undefined') ? GATE_DEFS[g.type] : null;
      if (def && (def.cat === 'basic' || def.cat === 'multi')) {
        gateTypeCounts[g.type] = (gateTypeCounts[g.type] || 0) + 1;
      }
    });
    var gateTypeKeys = Object.keys(gateTypeCounts);
    var gatesUsedHTML = '';
    if (gateTypeKeys.length > 0) {
      var gateRows = gateTypeKeys.map(function(type) {
        var def = (typeof GATE_DEFS !== 'undefined') ? GATE_DEFS[type] : null;
        var lbl = def ? def.label : type;
        var inputCount = def ? def.inputs : '?';
        var count = gateTypeCounts[type];
        return '<div class="insp-gate-used-row">'+
          '<span class="insp-gate-used-badge">'+lbl+(inputCount>2?inputCount:'')+'</span>'+
          '<span class="insp-gate-used-name">'+type.replace(/(\d+)$/,' ($1-input)')+'</span>'+
          '<span class="insp-gate-used-count">×'+count+'</span>'+
        '</div>';
      }).join('');
      gatesUsedHTML =
        '<div class="insp-sec" style="margin-top:8px">'+
          '<div class="insp-sec-hdr"><span class="insp-icon">🔲</span>Gates Used</div>'+
          '<div class="insp-gates-used-list">'+gateRows+'</div>'+
        '</div>';
    } else {
      gatesUsedHTML =
        '<div class="insp-sec" style="margin-top:8px">'+
          '<div class="insp-sec-hdr"><span class="insp-icon">🔲</span>Gates Used</div>'+
          '<div class="insp-empty" style="font-size:10px;padding:6px 0">No logic gates placed</div>'+
        '</div>';
    }

    circSec.innerHTML =
      '<div class="insp-sec">'+
        '<div class="insp-sec-hdr"><span class="insp-icon">⚡</span>Circuit Summary</div>'+
        '<div class="insp-stat-grid">'+
          '<div class="insp-stat-cell"><div class="insp-stat-num">'+gs.length+'</div><div class="insp-stat-lbl">COMPONENTS</div></div>'+
          '<div class="insp-stat-cell"><div class="insp-stat-num">'+cs.length+'</div><div class="insp-stat-lbl">WIRES</div></div>'+
          '<div class="insp-stat-cell"><div class="insp-stat-num">'+inputs+'</div><div class="insp-stat-lbl">INPUTS</div></div>'+
          '<div class="insp-stat-cell"><div class="insp-stat-num">'+outputs+'</div><div class="insp-stat-lbl">OUTPUTS</div></div>'+
        '</div>'+
        (catChips ? '<div class="insp-cat-row">'+catChips+'</div>' : '')+
        '<div class="insp-row"><span class="insp-lbl">Clock sources</span><span class="insp-val '+(clocks?'accent':'warn')+'">'+clocks+'</span></div>'+
        '<div class="insp-row"><span class="insp-lbl">Unconnected pins</span><span class="insp-val '+(_countUnconnected(gs,cs)?'warn':'hi')+'">'+_countUnconnected(gs,cs)+'</span></div>'+
      '</div>'+
      gatesUsedHTML;

    // ── Gate Inspector ───────────────────────────────────────────
    if (!sel) {
      if (hint) hint.textContent = 'Click a gate to inspect';
      gateSec.innerHTML = '<div class="insp-empty">↖ Click any gate on the canvas<br>to see its properties here</div>';
      return;
    }
    var g = gs.find(function(x){ return x.id===sel; });
    if (!g) { gateSec.innerHTML=''; return; }
    if (hint) hint.textContent = g.type + ' #' + g.id;

    var def = (typeof GATE_DEFS!=='undefined') ? GATE_DEFS[g.type] : {inputs:0,outputs:0,w:0,h:0,cat:'',label:g.type};
    var outVals = sv[g.id] || [0];

    // Signal value rows
    function sigBadge(v) {
      if (v===1) return '<span class="insp-badge hi">● HIGH</span>';
      if (v===0) return '<span class="insp-badge lo">○ LOW</span>';
      return '<span class="insp-badge nc">— N/C</span>';
    }

    // Input connections
    var inConns = '';
    for (var i=0; i<def.inputs; i++) {
      var conn = cs.find(function(c){ return c.toId===g.id && c.toPin===i; });
      var pinLabels = {
        'INPUT':[], 'CLOCK':[], 'OUTPUT':['In'], 'LED':['In'],
        'BUFFER':['A'], 'NOT':['A'],
        'AND':['A','B'],'OR':['A','B'],'NAND':['A','B'],'NOR':['A','B'],'XOR':['A','B'],'XNOR':['A','B'],
        'AND3':['A','B','C'],'OR3':['A','B','C'],'NAND3':['A','B','C'],'NOR3':['A','B','C'],'AND4':['A','B','C','D'],'OR4':['A','B','C','D'],
        'SR_FF':['S','R','CLK'],'D_FF':['D','CLK'],'JK_FF':['J','K','CLK'],'T_FF':['T','CLK'],
        'MUX2':['A','B','S'],'MUX4':['D0','D1','D2','D3','S0','S1'],
        'DEMUX2':['In','S'],'DEMUX4':['In','S0','S1'],'DEC2':['A','B'],'DEC3':['A','B','C'],
        'ENC4':['D0','D1','D2','D3'],'PRIO4':['D0','D1','D2','D3'],
        'BIN2HEX':['B0','B1','B2','B3'],'SEG7':['B0','B1','B2','B3'],'COMP1':['A','B'],'COMP2':['A0','A1','B0','B1'],
        'HADD':['A','B'],'FADD':['A','B','Ci'],'ADD2':['A0','A1','B0','B1','Ci'],'SUB2':['A0','A1','B0','B1','Bi'],
        'ALU1':['A','B','Ci','S0','S1'],'PAR4':['D0','D1','D2','D3'],
      };
      var lbl = (def && def._inLabels ? def._inLabels[i] : null) || (pinLabels[g.type]||[])[i] || ('pin'+i);
      var srcName = '(unconnected)';
      var sigVal  = null;
      if (conn) {
        var srcGate = gs.find(function(x){ return x.id===conn.fromId; });
        srcName = srcGate ? (srcGate.type+(srcGate.label?' "'+srcGate.label+'"':'')+ ' #'+srcGate.id) : ('Gate #'+conn.fromId);
        sigVal = (sv[conn.fromId]||[])[conn.fromPin||0];
        if (sigVal===undefined) sigVal=null;
      }
      inConns +=
        '<div class="insp-conn-item">'+
          '<span style="color:var(--nx-text-3);min-width:24px">'+lbl+'</span>'+
          '<span class="insp-conn-arrow">←</span>'+
          '<span style="flex:1">'+escHtml(srcName)+'</span>'+
          (sigVal!==null ? '<span class="insp-conn-val '+(sigVal?'hi':'lo')+'">'+sigVal+'</span>' : '<span class="insp-conn-val" style="color:var(--nx-text-3)">—</span>')+
        '</div>';
    }

    // Output connections
    var outConns = '';
    var outLabels = {
      'SR_FF':['Q','Q\''],'D_FF':['Q','Q\''],'JK_FF':['Q','Q\''],'T_FF':['Q','Q\''],
      'HADD':['S','C'],'FADD':['S','Co'],'ADD2':['S0','S1','Co'],'SUB2':['D0','D1','Bo'],'ALU1':['F','Co'],'PAR4':['Pe','Po'],
      'COMP1':['>','=','<'],'COMP2':['>','=','<'],
      'DEMUX2':['Y0','Y1'],'DEMUX4':['Y0','Y1','Y2','Y3'],'DEC2':['Y0','Y1','Y2','Y3'],
      'ENC4':['A0','A1'],'PRIO4':['A0','A1','GS'],
      'BIN2HEX':['H0','H1','H2','H3'],'SEG7':['a','b','c','d','e','f','g'],
    };
    for (var j=0; j<def.outputs; j++) {
      var destConns = cs.filter(function(c){ return c.fromId===g.id && (c.fromPin||0)===j; });
      var oLbl = (def && def._outLabels ? def._outLabels[j] : null) || (outLabels[g.type]||[])[j] || (def.outputs===1?'Out':'Out'+j);
      var ov = (outVals[j]!==undefined) ? outVals[j] : (j===1?1:0);
      outConns +=
        '<div class="insp-conn-item">'+
          '<span style="color:var(--nx-text-3);min-width:24px">'+oLbl+'</span>'+
          '<span class="insp-conn-arrow '+(ov?'hi':'lo')+'">'+ov+'</span>'+
          '<span style="flex:1">'+(destConns.length ? destConns.map(function(c){
            var dg=gs.find(function(x){return x.id===c.toId;});
            return dg?(dg.type+(dg.label?' "'+escHtml(dg.label)+'"':'')+'#'+dg.id):'#'+c.toId;
          }).join(', ') : '<span style="color:var(--nx-text-3)">(unconnected)</span>')+'</span>'+
        '</div>';
    }

    // FF state section
    var ffState = '';
    if (['SR_FF','D_FF','JK_FF','T_FF'].includes(g.type)) {
      ffState =
        '<div class="insp-sec">'+
          '<div class="insp-sec-hdr"><span class="insp-icon">⟳</span>Flip-Flop State</div>'+
          '<div class="insp-row"><span class="insp-lbl">Q (stored)</span>'+sigBadge(g.q??0)+'</div>'+
          '<div class="insp-row"><span class="insp-lbl">Q\' (complement)</span>'+sigBadge(g.nq??1)+'</div>'+
          '<div class="insp-row"><span class="insp-lbl">Prev CLK</span><span class="insp-val">'+( g.prevClk??0)+'</span></div>'+
          '<div class="insp-row"><span class="insp-lbl">Trigger edge</span><span class="insp-val '+(g.fallingEdge?'warn':'accent')+'">'+(g.fallingEdge?'Falling ↓':'Rising ↑')+'</span></div>'+
        '</div>';
    }

    // Clock state
    var clkState = '';
    if (g.type==='CLOCK') {
      clkState =
        '<div class="insp-sec">'+
          '<div class="insp-sec-hdr"><span class="insp-icon">⏱</span>Clock State</div>'+
          '<div class="insp-row"><span class="insp-lbl">Current value</span>'+sigBadge(g.clockVal??0)+'</div>'+
        '</div>';
    }

    // INPUT / OUTPUT signal
    var ioState = '';
    if (g.type==='INPUT') {
      ioState =
        '<div class="insp-sec">'+
          '<div class="insp-sec-hdr"><span class="insp-icon">▶</span>Signal</div>'+
          '<div class="insp-row"><span class="insp-lbl">Value</span>'+sigBadge(g.value??0)+'</div>'+
        '</div>';
    }
    if (g.type==='OUTPUT'||g.type==='LED') {
      var iv = sv['in_'+g.id]??0;
      ioState =
        '<div class="insp-sec">'+
          '<div class="insp-sec-hdr"><span class="insp-icon">◀</span>Signal</div>'+
          '<div class="insp-row"><span class="insp-lbl">Received</span>'+sigBadge(iv)+'</div>'+
        '</div>';
    }

    // Main gate info
    gateSec.innerHTML =
      '<div class="insp-sec">'+
        '<div class="insp-sec-hdr"><span class="insp-icon">⬡</span>Gate Properties</div>'+
        '<div class="insp-row"><span class="insp-lbl">Type</span><span class="insp-val accent">'+g.type+'</span></div>'+
        '<div class="insp-row"><span class="insp-lbl">ID</span><span class="insp-val">#'+g.id+'</span></div>'+
        '<div class="insp-row"><span class="insp-lbl">Label</span><span class="insp-val">'+escHtml(g.label||'—')+'</span></div>'+
        '<div class="insp-row"><span class="insp-lbl">Category</span><span class="insp-val '+(def.cat||'')+'" style="text-transform:uppercase;letter-spacing:.06em">'+(def.cat||'—')+'</span></div>'+
        '<div class="insp-row"><span class="insp-lbl">Inputs / Outputs</span><span class="insp-val">'+def.inputs+' / '+def.outputs+'</span></div>'+
        '<div class="insp-row"><span class="insp-lbl">Size (w×h)</span><span class="insp-val">'+def.w+'×'+def.h+'</span></div>'+
        '<div class="insp-row"><span class="insp-lbl">Position</span><span class="insp-val">('+Math.round(g.x)+', '+Math.round(g.y)+')</span></div>'+
      '</div>'+
      ioState + clkState + ffState +
      (def.inputs>0 ? '<div class="insp-sec"><div class="insp-sec-hdr"><span class="insp-icon">↙</span>Input Connections</div><div class="insp-conn-list">'+inConns+'</div></div>' : '')+
      (def.outputs>0 ? '<div class="insp-sec"><div class="insp-sec-hdr"><span class="insp-icon">↗</span>Output Connections</div><div class="insp-conn-list">'+outConns+'</div></div>' : '');
  }

  function _countUnconnected(gs, cs) {
    var count = 0;
    gs.forEach(function(g) {
      var def = (typeof GATE_DEFS!=='undefined') ? GATE_DEFS[g.type] : null;
      if (!def) return;
      for (var i=0; i<def.inputs; i++) {
        if (!cs.find(function(c){ return c.toId===g.id && c.toPin===i; })) count++;
      }
    });
    return count;
  }

  function push(){
    if(currentPanel==='validate'){
      var autoChk=document.getElementById('vld-auto-chk');
      if(autoChk&&autoChk.checked) runValidation();
      return;
    }
    if(currentPanel==='truthtable'){
      var ttAuto=document.getElementById('tt-auto-chk');
      if(ttAuto&&ttAuto.checked){
        if(_ttDebounce) clearTimeout(_ttDebounce);
        _ttDebounce=setTimeout(function(){ runTruthTable(); runGateTruthTable(); },300);
      }
      return;
    }
    if(currentPanel==='inspect'){
      renderInspector();
      return;
    }
    // Code mode
    var ed=document.getElementById('cp-editor'); if(!ed) return;
    var code=generate(currentLang);
      if(ed.value!==code){ ed.value=code; updateLines(); }
      var gc=(typeof gates!=='undefined')?gates.length:0;
      var cc=(typeof connections!=='undefined')?connections.length:0;
      if(lastExport && !lastExport.ok){
        // Refused on purpose: the editor shows an explanation instead of code that would behave differently from the simulator.
        var kinds={}; lastExport.unsupported.forEach(function(u){kinds[u.type]=1;});
        setStatus('warn','Not exported — unsupported: '+Object.keys(kinds).join(', ')+' (see the explanation above)');
      } else setStatus('ok','Synced — '+gc+' gates · '+cc+' wires');
  }

  // ── Apply JSON → canvas ──────────────────────────────────────────
  function applyCode(){
    if(currentLang!=='json'){setStatus('warn','Switch to JSON tab to apply');return;}
    var ed=document.getElementById('cp-editor'); if(!ed) return;
    try{
      var obj=JSON.parse(ed.value);
      if(!Array.isArray(obj.gates))       throw new Error('"gates" must be an array');
      if(!Array.isArray(obj.connections)) throw new Error('"connections" must be an array');
      var defs=(typeof GATE_DEFS!=='undefined')?GATE_DEFS:(window.GATE_DEFS||null);
      obj.gates.forEach(function(g,i){
        if(!g.type)                   throw new Error('gate['+i+'] missing type');
        if(defs&&!defs[g.type])       throw new Error('gate['+i+'] unknown type "'+g.type+'"');
        if(typeof g.x!=='number')     throw new Error('gate['+i+'] x must be number');
        if(typeof g.y!=='number')     throw new Error('gate['+i+'] y must be number');
        if(g.id===undefined)          throw new Error('gate['+i+'] missing id');
      });
      var ids=new Set(obj.gates.map(function(g){return g.id;}));
      obj.connections.forEach(function(c,i){
        if(!ids.has(c.fromId)) throw new Error('connection['+i+'] unknown fromId '+c.fromId);
        if(!ids.has(c.toId))   throw new Error('connection['+i+'] unknown toId '+c.toId);
      });
      // Normalise + bound whatever the user typed (limits, finite coordinates, pin ranges, label length) before it is applied.
      if(typeof NXCircuit!=='undefined'){
        var extra = (window.CustomIC && CustomIC.extraDefs) ? CustomIC.extraDefs() : undefined;
        var san=NXCircuit.sanitize(obj,defs,extra);
        if(!san.ok) throw new Error(san.error);
        obj={gates:san.circuit.gates,connections:san.circuit.connections,nextId:san.circuit.nextId};
      }
      if(typeof snapshot==='function') snapshot(); var prev={};
      if(typeof gates!=='undefined') gates.forEach(function(g){prev[g.id]=g;});
      gates=obj.gates.map(function(g){
        var p=prev[g.id]||{};
        return{id:g.id,type:g.type,x:g.x,y:g.y,
          label:g.label||p.label||'',value:g.value!==undefined?g.value:(p.value||0),
          clockVal:p.clockVal||0,q:p.q||0,nq:p.nq!==undefined?p.nq:1,prevClk:p.prevClk||0};
      });
      connections=obj.connections.map(function(c){
        return{fromId:c.fromId,fromPin:c.fromPin||0,toId:c.toId,toPin:c.toPin||0};
      });
      if(typeof obj.nextId==='number') nextId=obj.nextId; window._conns=connections;
      if(typeof WF!=='undefined'&&WF.reset) WF.reset();
      if(typeof simulate==='function') simulate();
      if(typeof render==='function') render();
      if(typeof updateProps==='function') updateProps();
      if(typeof renderCircuitTruthTable==='function') renderCircuitTruthTable();
      setStatus('ok','✓ Applied — '+obj.gates.length+' gates · '+obj.connections.length+' wires');
    }catch(err){setStatus('error','✖ '+err.message);}
  }

  function setStatus(type,msg){
    var dot=document.getElementById('cp-dot'),el=document.getElementById('cp-msg');
    if(dot) dot.className=type==='error'?'err':type==='warn'?'warn':'';
    if(el)  el.textContent=msg;
  }
  function updateLines(){
    var ed=document.getElementById('cp-editor'),ln=document.getElementById('cp-line-nums');
    if(!ed||!ln) return;
    var n=ed.value.split('\n').length,t='';
    for(var i=1;i<=n;i++) t+=i+'\n';
    ln.textContent=t; ln.scrollTop=ed.scrollTop;
  }

  // ================================================================
  //  BUILD
  // ================================================================
  function build(){
    // ── Inject styles ──────────────────────────────────────────────
    var s=document.createElement('style');
    s.textContent=`
      #right-panel{width:260px;min-width:180px;max-width:600px;flex-shrink:0;background:var(--nx-surface);
        border-left:1px solid color-mix(in srgb, var(--nx-text) 8%, transparent);display:flex;flex-direction:column;
        overflow:hidden;font-family:'JetBrains Mono',monospace;position:relative;}

      /* ── Mode switcher bar ── */
      #cp-mode-bar{flex-shrink:0;display:flex;gap:0;background:var(--nx-bg);
        border-bottom:2px solid color-mix(in srgb, var(--nx-text) 8%, transparent);padding:8px 10px 0;}
      .cp-mode-btn{flex:1;padding:7px 8px;font-family:'JetBrains Mono',monospace;
        font-size:10px;font-weight:700;letter-spacing:.05em;text-transform:uppercase;
        background:color-mix(in srgb, var(--nx-text) 3%, transparent);border:1px solid color-mix(in srgb, var(--nx-text) 7%, transparent);
        color:var(--nx-text-3);cursor:pointer;transition:all .15s;text-align:center;
        border-bottom:none;border-radius:6px 6px 0 0;}
      .cp-mode-btn+.cp-mode-btn{border-left:none;}
      .cp-mode-btn:hover{color:var(--nx-text-3);background:color-mix(in srgb, var(--nx-text) 6%, transparent);}
      .cp-mode-btn.active[data-mode="code"]{background:var(--nx-surface);color:var(--nx-accent);
        border-color:color-mix(in srgb, var(--nx-accent) 28%, transparent);box-shadow:var(--nx-shadow-sm);}
      .cp-mode-btn.active[data-mode="validate"]{background:var(--nx-surface);color:var(--nx-warning-text);
        border-color:color-mix(in srgb, var(--nx-warning) 28%, transparent);box-shadow:var(--nx-shadow-sm);}

      /* ── Code panel ── */
      #cp-header{flex-shrink:0;background:var(--nx-bg);border-bottom:1px solid color-mix(in srgb, var(--nx-text) 7%, transparent);padding:8px 10px 0;}
      #cp-title-row{display:flex;align-items:center;gap:6px;margin-bottom:7px;}
      #cp-icon{font-size:13px;color:var(--nx-accent);}
      #cp-title{font-size:11px;font-weight:700;color:var(--nx-text-2);}
      #cp-badge{font-size:8px;background:color-mix(in srgb, var(--nx-accent-solid) 10%, transparent);border:1px solid color-mix(in srgb, var(--nx-accent) 25%, transparent);color:var(--nx-accent);border-radius:10px;padding:1px 6px;}
      #cp-lang-tabs{display:flex;gap:2px;overflow-x:auto;scrollbar-width:none;padding-bottom:0;}
      #cp-lang-tabs::-webkit-scrollbar{display:none;}
      .cp-lang{flex-shrink:0;padding:4px 9px;font-family:'JetBrains Mono',monospace;font-size:9px;font-weight:600;
        border:1px solid transparent;border-bottom:none;background:transparent;color:var(--nx-text-3);
        cursor:pointer;border-radius:4px 4px 0 0;transition:all .13s;letter-spacing:.04em;text-transform:uppercase;}
      .cp-lang:hover{color:var(--nx-text-3);background:color-mix(in srgb, var(--nx-text) 4%, transparent);}
      .cp-lang.active{background:var(--nx-surface);color:var(--nx-accent);border-color:color-mix(in srgb, var(--nx-text) 8%, transparent);border-bottom-color:var(--nx-border);position:relative;z-index:1;}
      #cp-editor-wrap{flex:1;display:flex;overflow:hidden;min-height:0;}
      #cp-line-nums{width:30px;flex-shrink:0;background:var(--nx-bg);border-right:1px solid color-mix(in srgb, var(--nx-text) 4%, transparent);
        padding:10px 4px 10px 0;font-size:10px;line-height:1.65;color:var(--nx-text-3);text-align:right;
        user-select:none;overflow:hidden;scrollbar-width:none;}
      #cp-editor{flex:1;resize:none;outline:none;border:none;background:transparent;color:var(--nx-text-2);
        font-family:'JetBrains Mono',monospace;font-size:10.5px;line-height:1.65;
        padding:10px 8px;white-space:pre;overflow:auto;tab-size:2;caret-color:var(--nx-accent);
        scrollbar-width:thin;scrollbar-color:color-mix(in srgb, var(--nx-text) 6%, transparent) transparent;}
      #cp-editor::selection{background:color-mix(in srgb, var(--nx-accent-solid) 20%, transparent);}
      #cp-actions{flex-shrink:0;display:flex;gap:4px;padding:6px 8px;
        background:var(--nx-bg);border-top:1px solid color-mix(in srgb, var(--nx-text) 6%, transparent);}
      .cpab{flex:1;padding:4px 6px;font-family:'JetBrains Mono',monospace;font-size:9px;font-weight:600;
        border-radius:4px;cursor:pointer;border:1px solid color-mix(in srgb, var(--nx-text) 10%, transparent);
        background:color-mix(in srgb, var(--nx-text) 4%, transparent);color:var(--nx-text-3);transition:all .12s;letter-spacing:.03em;}
      .cpab:hover{background:color-mix(in srgb, var(--nx-text) 9%, transparent);color:var(--nx-text-2);}
      .cpab.ok{background:color-mix(in srgb, var(--nx-accent-solid) 14%, transparent);border-color:color-mix(in srgb, var(--nx-accent) 35%, transparent);color:var(--nx-accent);}
      .cpab.ok:hover{background:color-mix(in srgb, var(--nx-accent-solid) 24%, transparent);}
      .cpab:disabled{opacity:.3;cursor:not-allowed;}
      #cp-status{flex-shrink:0;display:flex;align-items:center;gap:6px;padding:4px 10px;
        background:var(--nx-bg);border-top:1px solid color-mix(in srgb, var(--nx-text) 4%, transparent);font-size:9px;min-height:24px;}
      #cp-dot{width:5px;height:5px;border-radius:50%;background:var(--nx-success);flex-shrink:0;transition:background .2s;}
      #cp-dot.err{background:var(--nx-danger);} #cp-dot.warn{background:var(--nx-warning);}
      #cp-msg{color:var(--nx-text-3);flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}
      #cp-hint{color:var(--nx-text-3);flex-shrink:0;}

      /* ── Validator panel ── */
      #vld-panel{flex:1;display:none;flex-direction:column;overflow:hidden;min-height:0;}
      #vld-toolbar{flex-shrink:0;display:flex;align-items:center;gap:8px;
        padding:8px 10px;background:var(--nx-bg);border-bottom:1px solid color-mix(in srgb, var(--nx-text) 6%, transparent);}
      #vld-run-btn{padding:5px 14px;font-family:'JetBrains Mono',monospace;font-size:9px;font-weight:700;
        background:color-mix(in srgb, var(--nx-warning) 14%, transparent);border:1px solid color-mix(in srgb, var(--nx-warning) 35%, transparent);color:var(--nx-warning-text);
        border-radius:5px;cursor:pointer;letter-spacing:.06em;transition:all .13s;}
      #vld-run-btn:hover{background:color-mix(in srgb, var(--nx-warning) 28%, transparent);box-shadow:var(--nx-shadow-sm);}
      #vld-auto-label{font-size:9px;color:var(--nx-text-3);display:flex;align-items:center;gap:5px;
        cursor:pointer;user-select:none;margin-left:auto;}
      #vld-auto-chk{accent-color:var(--nx-warning);width:12px;height:12px;cursor:pointer;}
      #vld-summary{flex-shrink:0;padding:7px 12px;font-size:10px;font-weight:600;
        border-bottom:1px solid color-mix(in srgb, var(--nx-text) 6%, transparent);display:flex;align-items:center;gap:8px;
        font-family:'JetBrains Mono',monospace;min-height:32px;}
      #vld-summary.ok{background:color-mix(in srgb, var(--nx-success) 5%, transparent);color:var(--nx-success-text);}
      #vld-summary.has-errors{background:color-mix(in srgb, var(--nx-danger) 6%, transparent);}
      #vld-summary.has-warnings{background:color-mix(in srgb, var(--nx-warning) 5%, transparent);}
      .vld-ok{color:var(--nx-success-text);}
      .vld-err-count{color:var(--nx-danger-text);}
      .vld-warn-count{color:var(--nx-warning-text);}
      #vld-body{flex:1;overflow-y:auto;padding:6px 6px 12px;
        scrollbar-width:thin;scrollbar-color:color-mix(in srgb, var(--nx-text) 6%, transparent) transparent;}
      .vld-group-label{font-size:8px;font-weight:700;letter-spacing:.12em;text-transform:uppercase;
        padding:8px 8px 3px;margin-top:4px;}
      .vld-group-label.err{color:var(--nx-danger-text);}
      .vld-group-label.warn{color:var(--nx-warning-text);}
      .vld-group-label.info{color:var(--nx-accent);}
      .vld-item{display:flex;align-items:flex-start;gap:8px;padding:8px 10px;margin-bottom:4px;
        border-radius:6px;border:1px solid color-mix(in srgb, var(--nx-text) 5%, transparent);background:color-mix(in srgb, var(--nx-text) 2%, transparent);
        cursor:pointer;transition:all .13s;}
      .vld-item:hover{background:color-mix(in srgb, var(--nx-text) 6%, transparent);border-color:color-mix(in srgb, var(--nx-text) 13%, transparent);}
      .vld-item.selected{border-color:color-mix(in srgb, var(--nx-warning) 45%, transparent);background:color-mix(in srgb, var(--nx-warning) 7%, transparent);}
      .vld-item.err{border-left:3px solid color-mix(in srgb, var(--nx-danger) 80%, transparent);}
      .vld-item.warn{border-left:3px solid color-mix(in srgb, var(--nx-warning) 80%, transparent);}
      .vld-item.info{border-left:3px solid color-mix(in srgb, var(--nx-accent) 80%, transparent);}
      .vld-icon{font-size:12px;flex-shrink:0;margin-top:1px;line-height:1;}
      .vld-icon.err{color:var(--nx-danger-text);}
      .vld-icon.warn{color:var(--nx-warning-text);}
      .vld-icon.info{color:var(--nx-accent);}
      .vld-text{display:flex;flex-direction:column;gap:4px;min-width:0;width:100%;}
      .vld-gate-chip{display:inline-block;font-size:8px;font-weight:700;letter-spacing:.05em;
        background:color-mix(in srgb, var(--nx-warning) 12%, transparent);border:1px solid color-mix(in srgb, var(--nx-warning) 25%, transparent);
        color:var(--nx-warning-text);border-radius:4px;padding:1px 6px;margin-bottom:1px;}
      .vld-msg{font-size:10px;color:var(--nx-text-3);line-height:1.55;word-break:break-word;}

      /* ── Resizer ── */
      #cp-resizer{position:absolute;left:0;top:0;bottom:0;width:4px;cursor:col-resize;z-index:10;transition:background .15s;}
      #cp-resizer:hover{background:color-mix(in srgb, var(--nx-accent-solid) 35%, transparent);}

      /* ── Light theme ── */
      [data-theme="light"] #right-panel{background:#fff;border-left:1px solid rgba(0,0,0,.1);}
      [data-theme="light"] #cp-mode-bar{background:#f0f2f5;border-bottom:2px solid rgba(0,0,0,.08);}
      [data-theme="light"] .cp-mode-btn{background:rgba(0,0,0,.03);border-color:rgba(0,0,0,.1);color:var(--nx-text-2);}
      [data-theme="light"] .cp-mode-btn:hover{background:rgba(0,0,0,.06);color:var(--nx-text-3);}
      [data-theme="light"] .cp-mode-btn.active[data-mode="code"]{background:#fff;color:var(--nx-accent);border-color:color-mix(in srgb, var(--nx-accent) 30%, transparent);box-shadow:var(--nx-shadow-sm);}
      [data-theme="light"] .cp-mode-btn.active[data-mode="validate"]{background:#fff;color:var(--nx-warning-text);border-color:color-mix(in srgb, var(--nx-warning) 30%, transparent);box-shadow:var(--nx-shadow-sm);}
      [data-theme="light"] #cp-header{background:var(--nx-accent-solid);border-bottom:1px solid rgba(0,0,0,.08);}
      [data-theme="light"] #cp-title{color:var(--nx-on-accent);}
      [data-theme="light"] #cp-icon{color:var(--nx-accent);}
      [data-theme="light"] #cp-badge{background:color-mix(in srgb, var(--nx-accent-solid) 10%, transparent);border-color:color-mix(in srgb, var(--nx-accent) 25%, transparent);color:var(--nx-accent);}
      [data-theme="light"] .cp-lang{color:var(--nx-text-2);}
      [data-theme="light"] .cp-lang:hover{background:rgba(0,0,0,.04);color:var(--nx-text-3);}
      [data-theme="light"] .cp-lang.active{background:var(--nx-accent-solid);color:var(--nx-accent);border-color:rgba(0,0,0,.1);border-bottom-color:var(--nx-accent);}
      [data-theme="light"] #cp-line-nums{background:var(--nx-surface-2);border-right:1px solid rgba(0,0,0,.08);color:var(--nx-text-2);}
      [data-theme="light"] #cp-editor{color:var(--nx-on-accent);caret-color:var(--nx-accent);}
      [data-theme="light"] #cp-editor-wrap{background:var(--nx-accent-solid);}
      [data-theme="light"] #cp-actions{background:#f0f2f5;border-top:1px solid rgba(0,0,0,.08);}
      [data-theme="light"] .cpab{background:rgba(0,0,0,.04);border-color:rgba(0,0,0,.12);color:var(--nx-text-3);}
      [data-theme="light"] .cpab:hover{background:rgba(0,0,0,.08);color:var(--nx-on-accent);}
      [data-theme="light"] .cpab.ok{background:color-mix(in srgb, var(--nx-accent-solid) 12%, transparent);border-color:color-mix(in srgb, var(--nx-accent) 30%, transparent);color:var(--nx-accent);}
      [data-theme="light"] #cp-status{background:#f0f2f5;border-top:1px solid rgba(0,0,0,.06);}
      [data-theme="light"] #cp-msg{color:var(--nx-text-2);}
      [data-theme="light"] #cp-hint{color:var(--nx-text-2);}
      [data-theme="light"] #vld-toolbar{background:#f0f2f5;border-bottom:1px solid rgba(0,0,0,.08);}
      [data-theme="light"] #vld-summary.ok{background:color-mix(in srgb, var(--nx-success) 7%, transparent);color:var(--nx-success-text);}
      [data-theme="light"] #vld-summary.has-errors{background:color-mix(in srgb, var(--nx-danger) 6%, transparent);}
      [data-theme="light"] #vld-summary.has-warnings{background:color-mix(in srgb, var(--nx-warning) 6%, transparent);}
      [data-theme="light"] .vld-item{background:rgba(0,0,0,.02);border-color:rgba(0,0,0,.07);}
      [data-theme="light"] .vld-item:hover{background:rgba(0,0,0,.05);border-color:rgba(0,0,0,.12);}
      [data-theme="light"] .vld-msg{color:var(--nx-text-3);}
    `;
    document.head.appendChild(s);

    var rp=document.getElementById('right-panel'); if(!rp) return;

    // Resizer
    var res=document.createElement('div'); res.id='cp-resizer'; rp.insertBefore(res,rp.firstChild);

    // Mode bar — 3 tabs
    var modeBar=document.createElement('div'); modeBar.id='cp-mode-bar';
    modeBar.setAttribute('role','tablist'); modeBar.setAttribute('aria-label','Analysis views');
    modeBar.innerHTML=
      '<button class="cp-mode-btn active" role="tab" data-mode="truthtable">Truth Table</button>'+
      '<button class="cp-mode-btn" role="tab" data-mode="code">Code</button>'+
      '<button class="cp-mode-btn" role="tab" data-mode="validate">Validate</button>'+
      '<button class="cp-mode-btn" role="tab" data-mode="inspect">Inspect</button>';
    rp.insertBefore(modeBar, res.nextSibling);

    // Validator panel (appended after existing code sections)
    var vldPanel=document.createElement('div'); vldPanel.id='vld-panel';
    vldPanel.innerHTML=
      '<div id="vld-toolbar">'+
        '<button id="vld-run-btn">▶ Run Check</button>'+
        '<label id="vld-auto-label">'+
          '<input type="checkbox" id="vld-auto-chk" checked> Auto-validate'+
        '</label>'+
      '</div>'+
      '<div id="vld-summary" class="ok"><span class="vld-ok">✔ Click Run Check to start</span></div>'+
      '<div id="vld-body"></div>';
    rp.appendChild(vldPanel);

    // Truth Table panel
    var ttPanel=document.createElement('div'); ttPanel.id='tt-panel';
    ttPanel.innerHTML=
      '<div id="tt-toolbar">'+
        '<button id="tt-run-btn" type="button">▶ Generate</button>'+
        '<label id="tt-auto-label">'+
          '<input type="checkbox" id="tt-auto-chk" checked> Auto'+
        '</label>'+
        '<button class="tt-exp-btn" id="tt-csv-btn" type="button" title="Copy truth table as CSV">CSV</button>'+
        '<button class="tt-exp-btn" id="tt-tex-btn" type="button" title="Copy truth table as LaTeX tabular">LaTeX</button>'+
        '<span id="tt-info"></span>'+
      '</div>'+
      /* Circuit truth table — always shown */
      '<div id="tt-circuit-wrap">'+
        '<div class="tt-sec-hdr"><span class="tt-sec-icon">⚡</span>Circuit Truth Table</div>'+
        '<div id="tt-panel-body"><div class="tt-empty">Circuit truth table will<br>appear here.</div></div>'+
      '</div>'+
      /* Gate truth table — shown only when a gate is selected */
      '<div id="tt-gate-wrap" style="display:none">'+
        '<div class="tt-sec-hdr tt-sec-hdr-gate">'+
          '<span class="tt-sec-icon">⬡</span>'+
          '<span id="tt-gate-title">Gate Truth Table</span>'+
        '</div>'+
        '<div id="tt-gate-body"></div>'+
      '</div>';
    rp.appendChild(ttPanel);

    // ── Inspect panel ─────────────────────────────────────────────
    var inspPanel = document.createElement('div'); inspPanel.id = 'insp-panel';
    inspPanel.innerHTML =
      '<div id="insp-toolbar">'+
        '<span id="insp-title">🔍 Inspector</span>'+
        '<span id="insp-hint">Click a gate to inspect</span>'+
      '</div>'+
      '<div id="insp-body">'+
        '<div id="insp-circuit-sec"></div>'+
        '<div id="insp-gate-sec"></div>'+
      '</div>';
    rp.appendChild(inspPanel);

    // Inject Inspect CSS
    var inspCSS = document.createElement('style');
    inspCSS.textContent = `
      #insp-panel{flex:1;display:none;flex-direction:column;overflow:hidden;min-height:0;}
      #insp-toolbar{flex-shrink:0;display:flex;align-items:center;justify-content:space-between;
        padding:8px 12px;background:var(--nx-bg);border-bottom:1px solid color-mix(in srgb, var(--nx-text) 6%, transparent);}
      #insp-title{font-family:'JetBrains Mono',monospace;font-size:10px;font-weight:700;
        color:var(--nx-accent);letter-spacing:.06em;}
      #insp-hint{font-family:'JetBrains Mono',monospace;font-size:9px;color:var(--nx-text-3);}
      #insp-body{flex:1;overflow-y:auto;padding:10px 8px;display:flex;flex-direction:column;gap:10px;
        scrollbar-width:thin;scrollbar-color:color-mix(in srgb, var(--nx-text) 6%, transparent) transparent;}

      .insp-sec{background:var(--nx-surface);border:1px solid color-mix(in srgb, var(--nx-text) 7%, transparent);border-radius:8px;overflow:hidden;}
      .insp-sec-hdr{padding:7px 12px;background:rgba(0,0,0,.3);
        font-family:'JetBrains Mono',monospace;font-size:9px;font-weight:700;
        color:var(--nx-text-3);letter-spacing:.1em;text-transform:uppercase;
        display:flex;align-items:center;gap:6px;}
      .insp-sec-hdr .insp-icon{font-size:11px;}
      .insp-row{display:flex;justify-content:space-between;align-items:center;
        padding:5px 12px;border-top:1px solid color-mix(in srgb, var(--nx-text) 4%, transparent);}
      .insp-row:first-of-type{border-top:none;}
      .insp-lbl{font-family:'JetBrains Mono',monospace;font-size:10px;color:var(--nx-text-3);}
      .insp-val{font-family:'JetBrains Mono',monospace;font-size:10px;color:var(--nx-text);font-weight:600;}
      .insp-val.hi{color:var(--nx-success-text);}
      .insp-val.lo{color:var(--nx-danger-text);}
      .insp-val.accent{color:var(--nx-accent);}
      .insp-val.warn{color:var(--nx-warning-text);}
      .insp-val.purple{color:var(--nx-purple);}

      .insp-badge{display:inline-flex;align-items:center;gap:4px;
        padding:2px 8px;border-radius:4px;font-family:'JetBrains Mono',monospace;font-size:10px;font-weight:700;}
      .insp-badge.hi{background:color-mix(in srgb, var(--nx-success) 12%, transparent);color:var(--nx-success-text);border:1px solid color-mix(in srgb, var(--nx-success) 25%, transparent);}
      .insp-badge.lo{background:color-mix(in srgb, var(--nx-danger) 10%, transparent);color:var(--nx-danger-text);border:1px solid color-mix(in srgb, var(--nx-danger) 20%, transparent);}
      .insp-badge.nc{background:color-mix(in srgb, var(--nx-border-strong) 12%, transparent);color:var(--nx-text-3);border:1px solid color-mix(in srgb, var(--nx-border-strong) 20%, transparent);}

      .insp-conn-list{padding:6px 10px;display:flex;flex-direction:column;gap:4px;}
      .insp-conn-item{font-family:'JetBrains Mono',monospace;font-size:9px;
        padding:4px 8px;background:rgba(0,0,0,.25);border-radius:4px;
        color:var(--nx-text-3);border-left:2px solid color-mix(in srgb, var(--nx-text) 8%, transparent);
        display:flex;align-items:center;gap:6px;}
      .insp-conn-item .insp-conn-arrow{color:var(--nx-accent);font-size:11px;}
      .insp-conn-item .insp-conn-val{margin-left:auto;}
      .insp-conn-item .hi{color:var(--nx-success-text);font-weight:700;}
      .insp-conn-item .lo{color:var(--nx-danger-text);font-weight:700;}

      .insp-stat-grid{display:grid;grid-template-columns:1fr 1fr;gap:1px;background:color-mix(in srgb, var(--nx-text) 4%, transparent);}
      .insp-stat-cell{padding:8px 12px;background:var(--nx-surface);display:flex;flex-direction:column;gap:2px;}
      .insp-stat-num{font-family:'JetBrains Mono',monospace;font-size:18px;font-weight:700;color:var(--nx-accent);}
      .insp-stat-lbl{font-family:'JetBrains Mono',monospace;font-size:9px;color:var(--nx-text-3);letter-spacing:.06em;}

      .insp-empty{font-family:'JetBrains Mono',monospace;font-size:10px;color:var(--nx-text-3);
        text-align:center;padding:32px 12px;line-height:2;}
      .insp-cat-row{display:flex;flex-wrap:wrap;gap:5px;padding:8px 12px;}
      .insp-cat-chip{padding:3px 9px;border-radius:20px;font-family:'JetBrains Mono',monospace;
        font-size:9px;font-weight:700;letter-spacing:.04em;}
      .insp-cat-chip.io   {background:color-mix(in srgb, var(--nx-warning) 10%, transparent);color:var(--nx-warning-text);border:1px solid color-mix(in srgb, var(--nx-warning) 20%, transparent);}
      .insp-cat-chip.basic{background:color-mix(in srgb, var(--nx-accent-solid) 10%, transparent);color:var(--nx-accent);border:1px solid color-mix(in srgb, var(--nx-accent) 20%, transparent);}
      .insp-cat-chip.multi{background:color-mix(in srgb, var(--nx-accent-solid) 10%, transparent);color:var(--nx-accent);border:1px solid color-mix(in srgb, var(--nx-accent) 20%, transparent);}
      .insp-cat-chip.ff   {background:color-mix(in srgb, var(--nx-purple) 10%, transparent);color:var(--nx-purple);border:1px solid color-mix(in srgb, var(--nx-purple) 20%, transparent);}
      .insp-cat-chip.msi  {background:color-mix(in srgb, var(--nx-success) 10%, transparent); color:var(--nx-success-text);border:1px solid color-mix(in srgb, var(--nx-success) 20%, transparent);}

      .insp-gates-used-list{padding:4px 12px 8px;}
      .insp-gate-used-row{display:flex;align-items:center;gap:8px;padding:4px 0;
        border-top:1px solid color-mix(in srgb, var(--nx-text) 4%, transparent);font-family:'JetBrains Mono',monospace;}
      .insp-gate-used-row:first-child{border-top:none;}
      .insp-gate-used-badge{background:color-mix(in srgb, var(--nx-accent-solid) 12%, transparent);color:var(--nx-accent);
        border:1px solid color-mix(in srgb, var(--nx-accent) 25%, transparent);border-radius:4px;
        padding:1px 6px;font-size:9px;font-weight:700;letter-spacing:.04em;min-width:36px;text-align:center;}
      .insp-gate-used-name{flex:1;font-size:10px;color:var(--nx-text-3);}
      .insp-gate-used-count{font-size:11px;font-weight:700;color:var(--nx-accent);}

      /* light theme */
      [data-theme="light"] #insp-panel{background:#fff;}
      [data-theme="light"] #insp-toolbar{background:#f0f2f5;border-bottom-color:rgba(0,0,0,.08);}
      [data-theme="light"] #insp-title{color:var(--nx-accent);}
      [data-theme="light"] #insp-hint{color:var(--nx-text-2);}
      [data-theme="light"] .insp-sec{background:var(--nx-accent-solid);border-color:rgba(0,0,0,.08);}
      [data-theme="light"] .insp-sec-hdr{background:rgba(0,0,0,.03);color:var(--nx-text-2);}
      [data-theme="light"] .insp-row{border-top-color:rgba(0,0,0,.05);}
      [data-theme="light"] .insp-lbl{color:var(--nx-text-2);}
      [data-theme="light"] .insp-val{color:var(--nx-on-accent);}
      [data-theme="light"] .insp-conn-item{background:rgba(0,0,0,.03);color:var(--nx-text-3);border-left-color:rgba(0,0,0,.1);}
      [data-theme="light"] .insp-stat-cell{background:var(--nx-accent-solid);}
      [data-theme="light"] .insp-stat-grid{background:rgba(0,0,0,.06);}
      [data-theme="light"] .insp-stat-num{color:var(--nx-accent);}
      [data-theme="light"] .insp-empty{color:var(--nx-text-2);}

      /* 4th mode btn */
      .cp-mode-btn.active[data-mode="inspect"]{background:var(--nx-surface);color:var(--nx-accent);
        border-color:color-mix(in srgb, var(--nx-accent) 28%, transparent);box-shadow:var(--nx-shadow-sm);}
      [data-theme="light"] .cp-mode-btn.active[data-mode="inspect"]{background:#fff;color:var(--nx-accent);
        border-color:color-mix(in srgb, var(--nx-accent) 30%, transparent);box-shadow:var(--nx-shadow-sm);}
    `;
    document.head.appendChild(inspCSS);

    // Add truth table CSS to the injected style
    var tts=document.createElement('style');
    tts.textContent=`
      #tt-panel{flex:1;display:none;flex-direction:column;overflow:hidden;min-height:0;}
      #tt-toolbar{flex-shrink:0;display:flex;align-items:center;gap:8px;
        padding:8px 10px;background:var(--nx-bg);border-bottom:1px solid color-mix(in srgb, var(--nx-text) 6%, transparent);}

      /* Two-section scroll container */
      #tt-circuit-wrap{flex-shrink:0;display:flex;flex-direction:column;max-height:55%;border-bottom:2px solid color-mix(in srgb, var(--nx-text) 7%, transparent);}
      #tt-gate-wrap{flex:1;display:flex;flex-direction:column;min-height:0;}

      .tt-sec-hdr{flex-shrink:0;display:flex;align-items:center;gap:7px;
        padding:6px 10px;background:rgba(0,0,0,.35);
        font-family:'JetBrains Mono',monospace;font-size:9px;font-weight:700;
        color:var(--nx-text-3);letter-spacing:.1em;text-transform:uppercase;border-bottom:1px solid color-mix(in srgb, var(--nx-text) 5%, transparent);}
      .tt-sec-icon{font-size:11px;}
      .tt-sec-hdr-gate{color:var(--nx-purple);}
      .tt-sec-hdr-gate .tt-sec-icon{color:var(--nx-purple);}
      #tt-toolbar{flex-shrink:0;display:flex;align-items:center;gap:8px;
        padding:8px 10px;background:var(--nx-bg);border-bottom:1px solid color-mix(in srgb, var(--nx-text) 6%, transparent);}
      #tt-run-btn{padding:5px 14px;font-family:'JetBrains Mono',monospace;font-size:9px;font-weight:700;
        background:color-mix(in srgb, var(--nx-accent-solid) 14%, transparent);border:1px solid color-mix(in srgb, var(--nx-accent) 35%, transparent);color:var(--nx-accent);
        border-radius:5px;cursor:pointer;letter-spacing:.06em;transition:all .13s;}
      #tt-run-btn:hover{background:color-mix(in srgb, var(--nx-accent-solid) 26%, transparent);}
      .tt-exp-btn{padding:4px 7px;font-family:'JetBrains Mono',monospace;font-size:8.5px;font-weight:700;
        background:color-mix(in srgb, var(--nx-text) 4%, transparent);border:1px solid color-mix(in srgb, var(--nx-text) 12%, transparent);
        color:var(--nx-text-2);border-radius:4px;cursor:pointer;letter-spacing:.03em;transition:all .12s;}
      .tt-exp-btn:hover{background:color-mix(in srgb, var(--nx-accent-solid) 14%, transparent);color:var(--nx-accent);border-color:color-mix(in srgb, var(--nx-accent) 35%, transparent);}
      #tt-auto-label{font-size:9px;color:var(--nx-text-3);display:flex;align-items:center;gap:5px;
        cursor:pointer;user-select:none;}
      #tt-auto-chk{accent-color:var(--nx-accent-solid);width:12px;height:12px;cursor:pointer;}
      #tt-info{font-size:9px;color:var(--nx-text-3);margin-left:auto;}
      #tt-panel-body{flex:1;overflow-y:auto;padding:8px 6px;
        scrollbar-width:thin;scrollbar-color:color-mix(in srgb, var(--nx-text) 6%, transparent) transparent;}
      #tt-gate-body{flex:1;overflow-y:auto;padding:8px 6px;
        scrollbar-width:thin;scrollbar-color:color-mix(in srgb, var(--nx-text) 6%, transparent) transparent;}
      .tt-empty{font-family:'JetBrains Mono',monospace;font-size:10px;color:var(--nx-text-3);
        text-align:center;padding:24px 12px;line-height:1.9;}
      .tt-tbl{width:100%;border-collapse:collapse;font-family:'JetBrains Mono',monospace;font-size:10px;}
      .tt-tbl th{padding:4px 8px;background:color-mix(in srgb, var(--nx-accent-solid) 14%, var(--nx-surface));color:var(--nx-accent);text-align:center;
        border:1px solid color-mix(in srgb, var(--nx-text) 7%, transparent);position:sticky;top:0;font-size:9px;letter-spacing:.06em;}
      .tt-tbl th.tt-out{color:var(--nx-warning-text);}
      .tt-tbl td{padding:3px 8px;text-align:center;border:1px solid color-mix(in srgb, var(--nx-text) 5%, transparent);}
      .tt-row{transition:background .1s;}
      .tt-row:hover{background:color-mix(in srgb, var(--nx-text) 6%, transparent) !important;filter:brightness(1.15);}
      .tt-row.tt-live{background:color-mix(in srgb, var(--nx-accent-solid) 10%, transparent) !important;border-left:3px solid var(--nx-accent);}
      .tt-row.tt-live td{color:var(--nx-accent);font-weight:700;}
      .tt-row-hi td{background:color-mix(in srgb, var(--nx-success) 4%, transparent);}
      .tt-idx{color:var(--nx-text-3) !important;font-size:8px;width:18px;}
      .tt-idx-val{color:var(--nx-text-3);font-size:9px;text-align:center;}
      .tt-v1{color:var(--nx-success-text);font-weight:700;}
      .tt-v0{color:var(--nx-danger-text);}
      .tt-out-v{font-weight:700;}

      /* light theme truth table */
      [data-theme="light"] #tt-panel{background:#fff;}
      [data-theme="light"] #tt-toolbar{background:#f0f2f5;border-bottom:1px solid rgba(0,0,0,.08);}
      [data-theme="light"] #tt-circuit-wrap{border-bottom-color:rgba(0,0,0,.1);}
      [data-theme="light"] .tt-sec-hdr{background:rgba(0,0,0,.03);color:var(--nx-text-2);border-bottom-color:rgba(0,0,0,.06);}
      [data-theme="light"] .tt-sec-hdr-gate{color:var(--nx-purple);}
      [data-theme="light"] .tt-tbl th{background:var(--nx-surface-2);color:var(--nx-accent);border-color:rgba(0,0,0,.1);}
      [data-theme="light"] .tt-tbl th.tt-out{color:var(--nx-warning-text);}
      [data-theme="light"] .tt-tbl td{border-color:rgba(0,0,0,.07);}
      [data-theme="light"] .tt-row-hi td{background:color-mix(in srgb, var(--nx-success) 5%, transparent);}
      [data-theme="light"] .tt-v1{color:var(--nx-success-text);}
      [data-theme="light"] .tt-v0{color:var(--nx-danger-text);}

      /* 3rd mode btn */
      .cp-mode-btn.active[data-mode="truthtable"]{background:var(--nx-surface);color:var(--nx-accent);
        border-color:color-mix(in srgb, var(--nx-accent) 28%, transparent);box-shadow:var(--nx-shadow-sm);}
      [data-theme="light"] .cp-mode-btn.active[data-mode="truthtable"]{background:#fff;color:var(--nx-accent);
        border-color:color-mix(in srgb, var(--nx-accent) 30%, transparent);box-shadow:var(--nx-shadow-sm);}
    `;
    document.head.appendChild(tts);

    // ── Panel show/hide ───────────────────────────────────────────
    var cpHeader  = document.getElementById('cp-header');
    var cpEdWrap  = document.getElementById('cp-editor-wrap');
    var cpActions = document.getElementById('cp-actions');
    var cpStatus  = document.getElementById('cp-status');

    function showPanel(mode){
      currentPanel=mode;
      var isCode=(mode==='code');
      var isVld =(mode==='validate');
      var isTT  =(mode==='truthtable');
      var isInsp=(mode==='inspect');
      if(cpHeader)  cpHeader.style.display  = isCode?'':'none';
      if(cpEdWrap)  cpEdWrap.style.display  = isCode?'':'none';
      if(cpActions) cpActions.style.display = isCode?'':'none';
      if(cpStatus)  cpStatus.style.display  = isCode?'':'none';
      vldPanel.style.display  = isVld  ?'flex':'none';
      ttPanel.style.display   = isTT   ?'flex':'none';
      inspPanel.style.display = isInsp ?'flex':'none';
      modeBar.querySelectorAll('.cp-mode-btn').forEach(function(b){
        b.classList.toggle('active', b.getAttribute('data-mode')===mode);
      });
      if(isCode){ push(); }
      else if(isVld){ window._validationErrors={}; if(typeof render==='function')render(); runValidation(); }
      else if(isTT) { runTruthTable(); runGateTruthTable(); }
      else if(isInsp){ renderInspector(); }
    }

    modeBar.querySelectorAll('.cp-mode-btn').forEach(function(btn){
      btn.addEventListener('click',function(){ showPanel(btn.getAttribute('data-mode')); });
    });

    document.getElementById('vld-run-btn').addEventListener('click', runValidation);
    document.getElementById('tt-run-btn').addEventListener('click', runTruthTable);
    document.getElementById('tt-csv-btn').addEventListener('click', function(){ copyTruthTable('csv'); });
    document.getElementById('tt-tex-btn').addEventListener('click', function(){ copyTruthTable('latex'); });

    // ── Lang tabs ─────────────────────────────────────────────────
    function syncHdlTbBtn() {
      var tbBtn = document.getElementById('cpab-tb');
      if (tbBtn) tbBtn.hidden = (currentLang !== 'verilog' && currentLang !== 'systemverilog' && currentLang !== 'vhdl');
    }
    syncHdlTbBtn();
    document.querySelectorAll('.cp-lang').forEach(function(btn){
      btn.addEventListener('click',function(){
        document.querySelectorAll('.cp-lang').forEach(function(b){b.classList.remove('active');});
        btn.classList.add('active'); currentLang=btn.dataset.lang;
        var ab=document.getElementById('cpab-apply');
        if(ab) ab.disabled=(currentLang!=='json');
        var hint=document.getElementById('cp-hint');
        if(hint) hint.textContent=currentLang==='json'?'Ctrl+Enter to apply':'Read-only';
        syncHdlTbBtn();
        push();
      });
    });

    // ── Editor ────────────────────────────────────────────────────
    var ed=document.getElementById('cp-editor');
    if(ed){
      ed.addEventListener('scroll',function(){
        var ln=document.getElementById('cp-line-nums'); if(ln) ln.scrollTop=ed.scrollTop;
      });
      ed.addEventListener('input',function(){
        updateLines();
        if(currentLang==='json') setStatus('warn','Unsaved — Ctrl+Enter to apply');
      });
      ed.addEventListener('keydown',function(e){
        if((e.ctrlKey||e.metaKey)&&e.key==='Enter'){e.preventDefault();applyCode();}
        if(e.key==='Tab'){
          e.preventDefault();
          var st=ed.selectionStart,en=ed.selectionEnd;
          ed.value=ed.value.slice(0,st)+'  '+ed.value.slice(en);
          ed.selectionStart=ed.selectionEnd=st+2; updateLines();
        }
      });
    }

    // ── Action buttons ────────────────────────────────────────────
    var ab=document.getElementById('cpab-apply'); if(ab) ab.addEventListener('click',applyCode);
    var fb=document.getElementById('cpab-format');
    if(fb) fb.addEventListener('click',function(){
      var ed2=document.getElementById('cp-editor'); if(!ed2) return;
      if(currentLang==='json'){
        try{ed2.value=JSON.stringify(JSON.parse(ed2.value),null,2);updateLines();setStatus('ok','Formatted ✓');}
        catch(e){setStatus('error','Invalid JSON: '+e.message);}
      }
    });
    var cb=document.getElementById('cpab-copy');
    if(cb) cb.addEventListener('click',function(){
      var ed2=document.getElementById('cp-editor'); if(!ed2) return;
      if(navigator.clipboard){
        navigator.clipboard.writeText(ed2.value).then(function(){
          setStatus('ok','Copied ✓'); setTimeout(function(){setStatus('ok','Synced');},2000);
        });
      } else { ed2.select(); document.execCommand('copy'); setStatus('ok','Copied ✓'); }
    });
    function downloadTextFile(filename, text) {
      var blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
      var url = URL.createObjectURL(blob);
      var a = document.createElement('a');
      a.href = url; a.download = filename; a.style.display = 'none';
      document.body.appendChild(a); a.click(); document.body.removeChild(a);
      setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
    }
    var dlBtn=document.getElementById('cpab-dl');
    if(dlBtn) dlBtn.addEventListener('click', function () {
      var ed2=document.getElementById('cp-editor'); if(!ed2) return;
      var exts={json:'json',python:'py',c:'c',cpp:'cpp',javascript:'js',arduino:'ino',verilog:'v',systemverilog:'sv',vhdl:'vhd'};
      var fname='circuit.'+(exts[currentLang]||'txt');
      downloadTextFile(fname, ed2.value);
      setStatus('ok', 'Downloaded ' + fname + ' ✓');
    });
    var tbBtn=document.getElementById('cpab-tb');
    if(tbBtn) tbBtn.addEventListener('click', function () {
      if (!window.NXCodegen || typeof NXCodegen.generateTestbench !== 'function') return;
      var gs=(typeof gates!=='undefined')?gates:[];
      var cs=(typeof connections!=='undefined')?connections:[];
      var res=NXCodegen.generateTestbench(currentLang, gs, cs);
      if (!res.ok) { setStatus('warn', res.error || 'Testbench unsupported for this circuit'); return; }
      downloadTextFile(res.filename, res.code);
      setStatus('ok', 'Downloaded ' + res.filename + ' ✓');
    });

    // ── Drag resize ───────────────────────────────────────────────
    var dragging=false,startX,startW;
    res.addEventListener('mousedown',function(e){
      dragging=true;startX=e.clientX;startW=rp.offsetWidth;
      document.body.style.cursor='col-resize';document.body.style.userSelect='none';
    });
    document.addEventListener('mousemove',function(e){
      if(!dragging) return;
      rp.style.width=Math.max(200,Math.min(600,startW+(startX-e.clientX)))+'px';
    });
    document.addEventListener('mouseup',function(){
      if(!dragging) return; dragging=false;
      document.body.style.cursor='';document.body.style.userSelect='';
      if(typeof resize==='function') resize();
    });

    push();
  }

  return { build:build, push:push,
    refreshInspector: function(){ if(currentPanel==='inspect') renderInspector(); },
    refreshGateTT:    function(){ if(currentPanel==='truthtable') runGateTruthTable(); }
  };
})();
