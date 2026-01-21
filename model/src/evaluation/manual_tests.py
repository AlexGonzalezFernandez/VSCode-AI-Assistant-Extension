TASK_TESTS = {
    6: {
        "function":"levenshtein_distance", 
        "tests": [
            (("book", "back"), 2),
            (("kitten", "sitting"), 3), 
            (("crash", "prompt"), 5),
            (("pass", "bass"), 1),
            (("banana", "banana"), 0)
        ]
    },
    7: {
        "function": "find_longest_word",
        "tests": [
            (("I'm currently working on a unit testing task",), "currently"),
            (("How are you doing today ???????",), "???????"),
            (("hi how are you?",), "you?")
        ],
    },
    9: {
        "function": "factorial",
        "tests": [
            ((5,), 120),
            ((1,), 1),
            ((0,), 1),
        ]
    },
    13: {
        "function": "char_freq",
        "tests": [
            (("hello",), {'h': 1, 'e': 1, 'l': 2, 'o': 1}),
            (("people",), {'p': 2, 'e': 2, 'o': 1, 'l': 1}),
            (("abcde",), {'a': 1, 'b': 1, 'c': 1, 'd': 1, 'e': 1})
        ]
    }, 
    20: {
        "function": "check_unique_list",
        "tests": [
            ((['rose', 'violet', 'poppy', 'rose'],), False),
            ((['pc', 'ps5', 'ps4', 'nintendo', 'laptop'],), True),
            ((['', '', ''],), False),
            (([''],), True)
        ]
    },
    31: {
        "function": "classify_words",
        "tests": [
            (("Luxury, Ant, Dormitory, Pro",),
             (
                 {"Luxury": 6, "Ant": 3, "Pro": 3},
                 {"Dormitory": 9}
             )
            ),

            (("Cat, Dog, Ant",),
             (
                 {"Cat": 3, "Dog": 3, "Ant": 3},
                 {}
             )
            ),

            (("Internationalization, Characterization",),
             (
                 {},
                 {"Internationalization": 20, "Characterization": 18}
             )
            ),

            (("Python",),
             (
                 {"Python": 6},
                 {}
             )
            ),
        ],
    },
    32: {
        "function": "all_substrings",
        "tests": [
            ("abc", ["a", "ab", "abc", "b", "bc", "c"]),
            ("hi", ["h", "hi", "i"]),
            ("a", ["a"]),
            ("", [])
        ]
    }
}