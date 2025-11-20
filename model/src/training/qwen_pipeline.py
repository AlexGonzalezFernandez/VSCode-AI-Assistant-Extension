# model/src/qwen_pipeline.py
from .config import TrainingConfig
from .data_loader import CodeDatasetHandler
from .trainer import TrainingExecutor # The SFTTrainer logic
from .model_merger import ModelMerger # The deployment logic

class QwenTrainingPipeline:
    def __init__(self, config: TrainingConfig):
        self.config = config
        self.data_handler = CodeDatasetHandler(config.dataset_name) # (data_loader.py)
        print("Data handler initialized.")
        self.executor = TrainingExecutor(config) # (trainer.py)
        print("Training executor initialized.")
        self.merger = ModelMerger(config) # (model_merger.py)
        print("Merger initialized.")
        print("QwenTrainingPipeline initialized with all components.")

    def run(self):
        print("--- Pipeline Started: Data Preparation ---")
        train_dataset = self.data_handler.load_and_prepare()

        print("\n--- Pipeline Step: Fine-Tuning Execution ---")
        # The executor runs the SFTTrainer and saves the LoRA adapter.
        self.executor.execute_training(train_dataset, self.data_handler.formatting_func)

        print("\n--- Pipeline Step: Deployment Merging ---")
        # The merger loads the adapter and base model to create the final artifact.
        self.merger.merge_and_save()

        print("\n--- Pipeline Complete! ---")