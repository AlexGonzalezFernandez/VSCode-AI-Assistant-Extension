import matplotlib
matplotlib.use("Agg")  # headless

import json
import matplotlib.pyplot as plt
import numpy as np

with open("full_benchmark_results.json", "r") as f:
    data = json.load(f)

models = ["base", "finetuned"]
topics = sorted(
    set(data["topic_wise"]["base"].keys())
    | set(data["topic_wise"]["finetuned"].keys())
)

# compute success rates
rates = {
    model: [
        (
            data["topic_wise"][model][topic]["passed"] /
            data["topic_wise"][model][topic]["total"]
            if data["topic_wise"][model][topic]["total"] > 0
            else 0.0
        )
        for topic in topics
    ]
    for model in models
}

x = np.arange(len(topics))
width = 0.35

plt.figure(figsize=(10, 4))

plt.bar(x - width/2, rates["base"], width, label="Base")
plt.bar(x + width/2, rates["finetuned"], width, label="Fine-tuned")

plt.xticks(x, topics, rotation=30, ha="right")
plt.ylabel("Success Rate")
plt.ylim(0.0, 1.0)
plt.title("Topic-wise Unit Test Success Rate (Temperature = 0.2)")
plt.grid(axis="y", linestyle="--", alpha=0.5)
plt.legend()

plt.tight_layout()
plt.savefig("plots/topic_wise_success_rate.png", dpi=300)
plt.close()

print("Topic-wise plot created successfully.")
