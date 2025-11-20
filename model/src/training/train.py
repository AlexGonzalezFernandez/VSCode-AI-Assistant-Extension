# model/src/train.py
from huggingface_hub import login 
import os
from dotenv import load_dotenv
from .config import TrainingConfig
from .qwen_pipeline import QwenTrainingPipeline

def main():
    load_dotenv() 
    print("Environment variables loaded from .env file.")
    hf_token = os.getenv("HUGGINGFACE_TOKEN") 
    
    if hf_token:
        print("Logging into Hugging Face using token from .env or OS environment...")
        
        login(token=hf_token, add_to_git_credential=True)
    else:
        print("HUGGINGFACE_TOKEN not set. Attempting unauthenticated access.")
    # 1. Initialize configuration
    config = TrainingConfig() # (config.py)
    # 2. Create the training pipeline
    pipeline = QwenTrainingPipeline(config) # (qwen_pipeline.py)
    # 3. Execute the pipeline
    pipeline.run()

if __name__ == "__main__":
    main()
