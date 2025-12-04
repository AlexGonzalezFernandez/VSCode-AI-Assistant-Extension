
from QwenFinetuner import (
    QwenConfig,
    QwenModel,
    InstructionDataset,
    QwenFineTuner,
    compute_perplexity_on_subset,
)


def main():
    config = QwenConfig(
        model_name="Qwen/Qwen2-1.5B-Instruct",
        dataset_name="flytech/python-codes-25k",
        dataset_split="train",
        max_length=1024,
        train_batch_size=1,
        grad_accumulation_steps=8,
        num_train_epochs=1,
        learning_rate=2e-5,
        output_dir="./qwen2-1_5b-alpaca-finetuned",
        system_prompt="You are a helpful assistant.",
    )

    # 2. Load model + tokenizer
    qwen_model = QwenModel(config)

    # 3. Build dataset
    train_dataset = InstructionDataset(qwen_model, config)

    # (Optional) quick perplexity before training
    compute_perplexity_on_subset(qwen_model, train_dataset, num_examples=50)

    # 4. Set up fine-tuner
    finetuner = QwenFineTuner(qwen_model, train_dataset, config)

    # 5. Train
    finetuner.train()

    # 6. Save model & tokenizer
    finetuner.save()


if __name__ == "__main__":
    main()