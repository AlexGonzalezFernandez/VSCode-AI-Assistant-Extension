from flask import Blueprint, render_template, request, Response, stream_with_context
from .ai.code_generator import CodeGenerator

bp = Blueprint('main', __name__)

@bp.route('/', methods=['GET'])
def index():
    return render_template('index.html', refactored_code=None)

@bp.route('/generate', methods=['POST'])
def generate():
    """
    Non-streaming fallback (your original flow).
    """
    original_code = request.form.get('original_code', '')
    user_prompt = request.form.get('user_prompt', '')

    generator = CodeGenerator()
    refactored_code = generator.refactor(original_code, user_prompt)

    return render_template(
        'index.html',
        original_code=original_code,
        user_prompt=user_prompt,
        refactored_code=refactored_code
    )

@bp.route('/generate-stream', methods=['POST'])
def generate_stream():
    original_code = request.form.get('original_code', '')
    user_prompt = request.form.get('user_prompt', '')
    
    if not original_code or not user_prompt:
        return {"error": "Missing parameters"}, 400
    
    generator = CodeGenerator()
    
    def generate():
        try:
            for chunk in generator.stream_refactor(original_code, user_prompt):
                yield chunk
        except Exception as e:
            yield f"\n\n[ERROR: {str(e)}]"
    
    return Response(generate(), mimetype='text/plain')
