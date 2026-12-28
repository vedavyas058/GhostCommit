"""Bounded behavioral checks on simple functions. Never execute repository code."""
import ast
import math
import operator
import re

FUNCTIONS={'sqrt':math.sqrt,'abs':abs,'sin':math.sin,'cos':math.cos,'tan':math.tan,
           'log':math.log,'exp':math.exp,'min':min,'max':max,'floor':math.floor,'ceil':math.ceil,
           'hypot':math.hypot,'pow':math.pow,'log10':math.log10}
COMPARE={ast.Lt:operator.lt,ast.LtE:operator.le,ast.Gt:operator.gt,ast.GtE:operator.ge,
         ast.Eq:operator.eq,ast.NotEq:operator.ne}

OPS={ast.Add:operator.add,ast.Sub:operator.sub,ast.Mult:operator.mul,ast.Div:operator.truediv,
     ast.Pow:operator.pow,ast.FloorDiv:operator.floordiv,ast.Mod:operator.mod}
NUM=r'[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d{1,3})?'
LITERAL=r'''(?:'''+NUM+r'''|true|false|True|False|"[\w .-]{0,80}"|'[\w .-]{0,80}')'''
EXAMPLES=re.compile(r'\b([A-Za-z_]\w*)\(\s*('+LITERAL+r'(?:\s*,\s*'+LITERAL+r'){0,7})\s*\)\s*(?:={1,3}|->|should (?:be|return)|returns?|\.toBe\()\s*('+LITERAL+r')(?![\w.])')
def expected(value):
    if value.startswith(("'",'"')):return value[1:-1]
    return {'true':True,'false':False}[value.lower()] if value.lower() in ('true','false') else float(value)

def matches(value,want):
    target=expected(want)
    if value is None:return False
    if type(value) is bool or type(target) is bool:return value is target
    if isinstance(value,str) or isinstance(target,str):return value==target
    return math.isclose(value,target,abs_tol=1e-8)

def arithmetic(expr,bindings,python=True):
    if isinstance(expr,ast.Name):value=bindings[expr.id]
    elif isinstance(expr,ast.Constant) and type(expr.value) in (str,bool,int,float):value=expr.value
    elif isinstance(expr,ast.Compare) and len(expr.ops)==1 and type(expr.ops[0]) in COMPARE:
        a,b=arithmetic(expr.left,bindings,python),arithmetic(expr.comparators[0],bindings,python)
        if not python and type(a)!=type(b) and (type(a) in (bool,str) or type(b) in (bool,str)):raise ValueError('Mixed comparison')
        return COMPARE[type(expr.ops[0])](a,b)
    elif isinstance(expr,ast.BoolOp):
        for part in expr.values:
            value=arithmetic(part,bindings,python)
            if type(value) is not bool:raise ValueError('Non-boolean operand')
            if value==isinstance(expr.op,ast.Or):break
        return value
    elif python and isinstance(expr,ast.UnaryOp) and isinstance(expr.op,ast.Not):
        return not arithmetic(expr.operand,bindings,python)
    elif python and isinstance(expr,ast.IfExp):
        branch=expr.body if arithmetic(expr.test,bindings,python) else expr.orelse
        return arithmetic(branch,bindings,python)
    elif isinstance(expr,ast.UnaryOp) and isinstance(expr.op,(ast.USub,ast.UAdd)):
        operand=arithmetic(expr.operand,bindings,python)
        if type(operand) not in (float,int):raise ValueError('Unsupported unary operand')
        value=(-1 if isinstance(expr.op,ast.USub) else 1)*operand
    elif isinstance(expr,ast.BinOp) and type(expr.op) in OPS:
        a,b=arithmetic(expr.left,bindings,python),arithmetic(expr.right,bindings,python)
        if type(a) not in (float,int) or type(b) not in (float,int):raise ValueError('Unsupported binary operands')
        if isinstance(expr.op,ast.Pow) and abs(b)>32:raise ValueError('Power limit')
        if not python and isinstance(expr.op,ast.FloorDiv):raise ValueError('Unsupported JavaScript expression')
        value=math.fmod(a,b) if not python and isinstance(expr.op,ast.Mod) else OPS[type(expr.op)](a,b)
    elif isinstance(expr,ast.Call) and 1<=len(expr.args)<=8 and not expr.keywords:
        if isinstance(expr.func,ast.Name) and python and expr.func.id in ('min','max','abs','pow'):
            fn=expr.func.id
        elif isinstance(expr.func,ast.Attribute) and isinstance(expr.func.value,ast.Name) and expr.func.value.id==('math' if python else 'Math'):
            fn=expr.func.attr
        else:raise ValueError('Unsupported call')
        args=[arithmetic(a,bindings,python) for a in expr.args]
        if any(type(v) not in (float,int) for v in args):raise ValueError('Unsupported arguments')
        value=FUNCTIONS[fn](*args)
    elif isinstance(expr,ast.Call) and not expr.args and not expr.keywords and isinstance(expr.func,ast.Attribute):
        receiver=arithmetic(expr.func.value,bindings,python)
        if not isinstance(receiver,str) or not receiver.isascii():raise ValueError('Unsupported receiver')
        methods={'strip':str.strip,'lower':str.lower,'upper':str.upper} if python else {'trim':str.strip,'toLowerCase':str.lower,'toUpperCase':str.upper}
        value=methods[expr.func.attr](receiver)
    elif isinstance(expr,ast.Attribute) and isinstance(expr.value,ast.Name) and (expr.value.id,expr.attr)==(('math','pi') if python else ('Math','PI')):
        value=math.pi
    else:raise ValueError('Unsupported expression')
    if isinstance(value,str) and len(value)<=120:return value
    if type(value) not in (bool,float,int) or abs(value)>1e15 or not math.isfinite(value):raise ValueError('Out of bounds')
    return value

def calculate(source,name,args,python):
    if python:
        matches=[f for f in ast.parse(source).body if isinstance(f,ast.FunctionDef) and f.name==name]
        if len(matches)!=1:return None
        f=matches[0]
        if f.decorator_list or len(f.body)>10 or not isinstance(f.body[-1],ast.Return):return None
        if f.args.vararg or f.args.kwarg or f.args.kwonlyargs:return None
        keys=[a.arg for a in f.args.posonlyargs+f.args.args]
        expr=f.body[-1].value
    else:
        signature=r'\s*\(([\w,: \t]*)\)\s*(?::\s*(?:number|boolean|string)\s*)?'
        body=r'''([\w., +*/%()<>!=&|\-'"]{1,400}?)'''
        m=re.findall(r'\bfunction\s+'+re.escape(name)+signature+r'\{\s*return[ \t]+'+body+r'\s*;?\s*\}',source)
        m+=re.findall(r'\b(?:const|let)\s+'+re.escape(name)+r'\s*='+signature+r'=>\s*'+body+r'\s*(?:;|$)',source,re.M)
        if len(m)!=1 or re.search(r'//|/\*|\+\+|--|\b(?:True|False|and|or|not)\b',m[0][1]):return None
        keys=[x.strip().split(':')[0].strip() for x in m[0][0].split(',')]
        tokens=re.split(r'''("[\w .-]*"|'[\w .-]*')''',m[0][1].strip())
        for i in range(0,len(tokens),2):
            if '"' in tokens[i] or "'" in tokens[i]:return None
            code=tokens[i].replace('===','==').replace('!==','!=').replace('&&',' and ').replace('||',' or ')
            tokens[i]=re.sub(r'\b(true|false)\b',lambda m:m[1].title(),code)
        code=''.join(tokens)
        expr=ast.parse(code,mode='eval').body
    if len(keys)!=len(args):return None
    bindings=dict(zip(keys,args))
    if python:
        for statement in f.body[:-1]:
            if statement is f.body[0] and isinstance(statement,ast.Expr) and isinstance(statement.value,ast.Constant) and isinstance(statement.value.value,str):continue
            if isinstance(statement,ast.If) and not statement.orelse and len(statement.body)==1 and isinstance(statement.body[0],ast.Return):
                if arithmetic(statement.test,bindings):return arithmetic(statement.body[0].value,bindings)
                continue
            if not isinstance(statement,ast.Assign) or len(statement.targets)!=1 or not isinstance(statement.targets[0],ast.Name):return None
            bindings[statement.targets[0].id]=arithmetic(statement.value,bindings,python)
    return arithmetic(expr,bindings,python)

def examples(text):
    for m in EXAMPLES.finditer(text):
        if re.match(r'\s*(?:[+*/^%]|-\s*\d)',text[m.end():]):continue
        values=[expected(x.strip()) for x in m[2].split(',')]
        if any(type(x) is float and abs(x)>1e9 for x in values):continue
        target=expected(m[3])
        if type(target) is float and not math.isfinite(target):continue
        yield m,m[1],values,m[3]

def observe(source,name,func,values):
    try:return calculate(source,func,values,name.endswith('.py'))
    except (KeyError,ValueError,TypeError,ArithmeticError,SyntaxError,RecursionError):return None

def test_cases(source):
    """Read literal expectations only. No test scripts, imports or fixtures are run."""
    for i,line in enumerate(source.splitlines(),1):
        line=line.strip()
        if not re.match(r'(?:assert\b|expect\(|(?:self\.)?assertEqual\()',line):continue
        normalized=re.sub(r'\)\s*\)\s*\.toBe\(',') = ',line)
        normalized=re.sub(r'(?:assert\.(?:equal|strictEqual)|assertEqual)\(\s*(\w+\([^()]*\))\s*,\s*',r'\1 = ',normalized)
        for m,func,args,want in examples(normalized):
            if not re.fullmatch(r'(?:assert\s+|(?:self\.)?|expect\(|assert\()',normalized[:m.start()]):continue
            if not re.fullmatch(r'\s*\)*\s*;?\s*(?:(?:#|//).*)?',normalized[m.end():]):continue
            yield i,m[0],func,args,want

def check_example(name,report,before,after):
    if not name.endswith(('.py','.js','.ts','.mjs','.cjs','.jsx','.tsx')):return []
    results=[]
    seen=set()
    for match,func,values,want in examples(report):
        if len(results)>=128:break
        key=(func,tuple((type(v),v) for v in values),want)
        if key in seen:continue
        seen.add(key)
        actual=[observe(src,name,func,values) for src in (before,after)]
        if actual[0] is None:continue
        for v in actual:
            results.append(dict(file=name,example=match[0],observed=str(v) if v is not None else 'Unavailable',expected=want,smoke=True,
                                **{'pass':matches(v,want)}))
    return results

def verdict(tests,paths):
    if not tests:return 'review'
    pairs=list(zip(tests[::2],tests[1::2]))
    if any(not b['pass'] or not b.get('smoke',True) or not a.get('smoke',True) for a,b in pairs):return 'blocked'
    improved={a.get('file',paths[0]) for a,b in pairs if not a['pass'] and b['pass']}
    if not improved:return 'review'
    return 'verified' if all(n in improved for n in paths) else 'review'
