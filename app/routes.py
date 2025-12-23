from flask import Blueprint, render_template, request, Response, stream_with_context
from ai.code_generator import CodeGenerator

bp = Blueprint("main", __name__)

@bp.route("/", methods=["GET"])
def index():
    return render_template("index.html", refactored_code=None)

@bp.route("/generate-stream", methods=["POST"])
def generate_stream():
    original_code = request.form.get("original_code", "")
    user_prompt = request.form.get("user_prompt", "")

    model_variant = request.form.get("model_variant", "finetuned").strip().lower()
    if model_variant not in {"base", "finetuned", "both"}:
        return {"error": "model_variant must be 'base', 'finetuned', or 'both'"}, 400

    if not original_code or not user_prompt:
        return {"error": "Missing parameters"}, 400

    # SSE helper (only used for compare mode)
    def sse(event: str, data: str) -> str:
        # SSE requires EACH newline to be its own data: line
        data = (data or "").replace("\r\n", "\n").replace("\r", "\n")
        lines = data.split("\n")
        payload = "\n".join([f"data: {line}" for line in lines])
        return f"event: {event}\n{payload}\n\n"

    # ✅ IMPORTANT FIX:
    # If model_variant is a SINGLE model, return plain text (NOT SSE),
    # because your extension's single-model path expects raw code, not event frames.
    if model_variant in {"base", "finetuned"}:
        gen = CodeGenerator(model_variant=model_variant)

        @stream_with_context
        def plain_chunks():
            try:
                for chunk in gen.stream_refactor(original_code, user_prompt):
                    yield chunk
            except Exception as e:
                yield f"\n\n[ERROR: {str(e)}]\n"

        return Response(plain_chunks(), mimetype="text/plain")

    @stream_with_context
    def compare_chunks():
        try:
            for v in ["base", "finetuned"]:
                gen = CodeGenerator(model_variant=v)
                yield sse("model", v)
                for chunk in gen.stream_refactor(original_code, user_prompt):
                    yield sse("chunk", chunk)
                yield sse("done", v)

            yield sse("all_done", "true")

        except Exception as e:
            yield sse("error", str(e))

    return Response(compare_chunks(), mimetype="text/event-stream")