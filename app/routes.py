from flask import Blueprint, render_template, request, jsonify
from .ai.code_generator import CodeGenerator # We will import this later

# Create a Blueprint for the main routes
bp = Blueprint('main', __name__)

@bp.route('/', methods=['GET', 'POST'])
def index():
    if request.method == 'POST':
        # 1. Get data from the form (snippet and refactor request)
        original_code = request.form.get('original_code')
        user_prompt = request.form.get('user_prompt')
        
        # 2. Code generation/refactoring logic with the AI model
        # For now, it's a placeholder.
        generator = CodeGenerator()
        refactored_code = generator.refactor(original_code, user_prompt)

        # 3. Return the result (jsonify or render the same template)
        return render_template('index.html', 
                               original_code=original_code, 
                               user_prompt=user_prompt, 
                               refactored_code=refactored_code)
        
    # Render the initial page with the form
    return render_template('index.html', refactored_code=None)