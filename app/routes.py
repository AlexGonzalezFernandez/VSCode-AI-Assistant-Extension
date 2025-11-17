from flask import Blueprint, render_template, request, Response
from ai.code_generator import CodeGenerator

bp = Blueprint('main', __name__)

@bp.route('/', methods=['GET'])
def index():
    return render_template('index.html', refactored_code=None)


@bp.route('/generate', methods=['POST'])
def generate():
    original_code = request.form.get('original_code', '')
    user_prompt = request.form.get('user_prompt', '')

    if not original_code or not user_prompt:
        return Response("Missing parameters", status=400, mimetype='text/plain')

    generator = CodeGenerator()

    try:
        refactored_code = generator.refactor(original_code, user_prompt)
    except Exception as e:
        # Optional: etwas logging hier
        return Response(f"[ERROR] {str(e)}", status=500, mimetype='text/plain')

    # 👉 Nur der AI-Output als Text (für VS Code Preview)
    return Response(refactored_code, mimetype='text/plain')


@bp.route('/generate-stream', methods=['POST'])
def generate_stream():
    original_code = request.form.get('original_code', '')
    user_prompt = request.form.get('user_prompt', '')

    if not original_code or not user_prompt:
        return {"error": "Missing parameters"}, 400

    generator = CodeGenerator()

    def generate_chunks():
        try:
            for chunk in generator.stream_refactor(original_code, user_prompt):
                yield chunk
        except Exception as e:
            yield f"\n\n[ERROR: {str(e)}]"

    return Response(generate_chunks(), mimetype='text/plain')
