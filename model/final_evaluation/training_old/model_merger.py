import torch
from transformers import AutoModelForCausalLM, AutoTokenizer
from peft import PeftModel
from .config import TrainingConfig

class ModelMerger:
    """
    Handles the final deployment step: merging the LoRA adapter weights 
    with the base model and saving the final artifact to disk.
    """
    def __init__(self, config: TrainingConfig):
        self.config = config
        self.device = config.get_device()
    

    def merge_and_save(self):
        """Merges LoRA weights back into base model for production use."""
        print("Merging model...")
        # Reload base in FP16
        base_model = AutoModelForCausalLM.from_pretrained(
            self.config.model_id,
            low_cpu_mem_usage=True,
            torch_dtype=torch.float16,
            device_map=self.device
        )
        
        # Load the trained adapters
        model_to_merge = PeftModel.from_pretrained(
                base_model,
                str(self.config.output_dir)
             )
        
        # Merge
        merged_model = model_to_merge.merge_and_unload()

        # Reload and save the tokenizer (ensure it matches the merged model)
        tokenizer = AutoTokenizer.from_pretrained(self.config.model_id)
        
        # Save final artifact
        print(f"Saving merged model to {self.config.merged_dir}")
        merged_model.save_pretrained(self.config.merged_dir)
        tokenizer.save_pretrained(self.config.merged_dir)
        print("Merge and save complete.  Artifact ready for backend deployment.")