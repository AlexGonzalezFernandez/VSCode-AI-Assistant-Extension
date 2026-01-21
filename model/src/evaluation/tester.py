# tester.py
import ast
from typing import Optional
        
def get_first_function_name(code: str) -> str | None:
    """
    Returns the name of the first function defined in the code.
    """
    try:
        tree = ast.parse(code)
    except SyntaxError:
        return None

    for node in tree.body:
        if isinstance(node, ast.FunctionDef):
            return node.name
    return None

def run_unit_tests(code: str, task_index: int, test_registry: dict):
    if task_index not in test_registry:
        raise ValueError(f"No tests defined for task {task_index}")

    spec = test_registry[task_index]
    expected_fname = spec["function"]
    tests = spec["tests"]

    env = {}
    try:
        exec(code, env)
    except Exception:
        return 0, len(tests)

    f = None
    if expected_fname in env:
        f = env[expected_fname]
    else:
        detected_fname = get_first_function_name(code)
        if detected_fname is None or detected_fname not in env:
            return 0, len(tests)
        f = env[detected_fname]

    passed = 0
    for args, expected in tests:
        try:
            if not isinstance(args, (tuple, list)):
                args = (args,)
                
            result = f(*args)
            if result == expected:
                passed += 1
        except Exception:
            pass

    return passed, len(tests)
