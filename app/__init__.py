from flask import Flask

def create_app(test_config=None):
    # Create and configure the application
    app = Flask(__name__, instance_relative_config=True)

    # Default configuration (can load from config.py later)
    app.config.from_mapping(
        SECRET_KEY='dev',  # Change in production
    )

    if test_config is None:
        # Load the configuration if it exists, when not in test mode
        app.config.from_pyfile('config.py', silent=True)
    else:
        # Load the test configuration
        app.config.from_mapping(test_config)

    # Import and register application routes
    from . import routes
    app.register_blueprint(routes.bp)

    # A simple test page
    @app.route('/hello')
    def hello():
        return 'Hello, World!'

    return app