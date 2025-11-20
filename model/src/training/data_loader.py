# model/src/data_loader.py
from datasets import load_dataset

class CodeDatasetHandler:
    def __init__(self, dataset_name):
        self.dataset_name = dataset_name

    def formatting_func(self, example):
        """Formats the dataset into the Instruct format."""
        # Logic extracted directly from your notebook
        if example.get('input'):
            text = f"### Instruction:\n{example['instruction']}\n\n### Input:\n{example['input']}\n\n### Response:\n{example['output']}"
        else:
            text = f"### Instruction:\n{example['instruction']}\n\n### Response:\n{example['output']}"
        return text

    def load_and_prepare(self):
        """Loads dataset and returns the training split."""
        print(f"Loading dataset: {self.dataset_name}...")
        dataset = load_dataset(self.dataset_name)
        return dataset["train"]