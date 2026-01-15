# model/src/train.py
from huggingface_hub import login 
import os
from dotenv import load_dotenv
from .config import TrainingConfig
from .qwen_pipeline import QwenTrainingPipeline
from evaluation.qualitative_eval import run_qualitative_evaluation
from datasets import load_dataset

def main():
    load_dotenv() 
    print("Environment variables loaded from .env file.")
    hf_token = os.getenv("HUGGINGFACE_TOKEN") 
    
    if hf_token:
        print("Logging into Hugging Face using token from .env or OS environment...")
        
        login(token=hf_token, add_to_git_credential=False)
    else:
        print("HUGGINGFACE_TOKEN not set. Attempting unauthenticated access.")
    # 1. Initialize configuration
    config = TrainingConfig() # (config.py)
    # 2. Create the training pipeline
    pipeline = QwenTrainingPipeline(config) # (qwen_pipeline.py)
    # 3. Execute the pipeline
    pipeline.run()
    ds = load_dataset("alex2110/CodeAlpaca-20k-split")
    eval_dataset = ds["validation"]
    run_qualitative_evaluation(
        model=pipeline.executor.model, 
        tokenizer=pipeline.executor.tokenizer,
        dataset=eval_dataset,
        num_samples=50
    )

if __name__ == "__main__":
    main()
