TASK_TESTS = {
    7: {
        "function": "find_longest_word",
        "topic": "String Processing",
        "tests": [
            (("I'm currently working on a unit testing task",), "currently"),
            (("How are you doing today ???????",), "???????"),
            (("hi how are you?",), "you?")
        ],
    },
    9: {
        "function": "factorial",
        "topic": "Recursion / Mathematics",
        "tests": [
            ((5,), 120),
            ((1,), 1),
            ((0,), 1),
        ]
    },
    13: {
        "function": "char_freq",
        "topic": "Data Structures",
        "tests": [
            (("hello",), {'h': 1, 'e': 1, 'l': 2, 'o': 1}),
            (("people",), {'p': 2, 'e': 2, 'o': 1, 'l': 1}),
            (("abcde",), {'a': 1, 'b': 1, 'c': 1, 'd': 1, 'e': 1})
        ]
    }, 
    20: {
        "function": "check_unique_list",
        "topic": "Data Structures",
        "tests": [
            ((['rose', 'violet', 'poppy', 'rose'],), False),
            ((['pc', 'ps5', 'ps4', 'nintendo', 'laptop'],), True),
            ((['', '', ''],), False),
            (([''],), True)
        ]
    },
    31: {
        "function": "classify_words",
        "topic": "Data Transformation & Generation",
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
        "topic": "Data Transformation & Generation", 
        "tests": [
            ("abc", ["a", "ab", "abc", "b", "bc", "c"]),
            ("hi", ["h", "hi", "i"]),
            ("a", ["a"]),
            ("", [])
        ]
    }, 
    33: {
        "function": "extract_words",
        "topic": "String Processing",
        "tests": [
            (("No more rythym",), ["rythym"]),
            (("crypt lynx myrrh grown",), ["crypt", "lynx", "myrrh"]),
            (("Absolutely normal sentence",), [])
        ]
    },
    35:  {
        "function": "validateCreditCardNumber",
        "topic": "Control Flow & Logic",
        "tests": [(("4532015112830366",), True),
                  (("4532015112830367",), False),
                  (("5500005555555559",), True),
                  (("7",), False)
        ]
    },
    36: {
        "function": "isPrime",
        "topic": "Control Flow & Logic",
        "tests": [((11,), True),
                  ((4,), False),
                  ((13,), True),
                  ((1,), False)
        ]
    }, 
    37:  {
        "function": "countElements",
        "topic": "Control Flow & Logic",
        "tests": [(([5, 6, 9, -1, 6],), 3),
                  (([1, 2, 3],), 3),
                  (([-1, -1, -1, -1],), 0)
        ]
    },
    38: {
        "function": "eucliadean_distance",
        "topic": "Recursion / Mathematics",
        "tests": [(((1, 2), (4, 6)), 5.0),
                  (((0, 0), (3, 4)), 5.0),
                  (((-1, -1), (2, 3)), 5.0)
        ]
    },
    39: {
        "function": "sum_sq_list",
        "topic": "Recursion / Mathematics",
        "tests": [(([1, 2, 3],), 14),
                  (([],), 0),
                  (([0, -1, -2],), 5)
        ]
    },
    40: {
        "function": "count_inversions",
        "topic": "Control Flow & Logic",
        "tests": [
            (([1, 2, 3, 4, 5],), 0),
            (([5, 4, 3, 2, 1],), 10),
            (([2, 4, 1, 3, 5],), 3),
            (([],), 0),
        ]
    },  
    41: {
            "function": "to_binary",
            "topic": "Data Transformation & Generation",
            "tests": [((10,), "1010"),
                      ((0,), ""),
                      ((5,), "101"),
                      ((255,), "11111111")
            ]
    }, 
    42: {
        "function": "matrix_inversion",
        "topic": "Recursion / Mathematics",
        "tests": [
                        (
                ([[1, 0],
                [0, 1]],),

                [[1, 0],
                [0, 1]]
            ),
            (
                ([[4, 7],
                [2, 6]],),

                [[0.6, -0.7],
                [-0.2, 0.4]]
            ), (
                ([[2, 0, 0],
                [0, 4, 0],
                [0, 0, 5]],),

                [[0.5, 0.0, 0.0],
                [0.0, 0.25, 0.0],
                [0.0, 0.0, 0.2]]
            ), (
                ([[1, 2, 3],
                [0, 1, 4],
                [5, 6, 0]],),

                [[-24, 18, 5],
                [20, -15, -4],
                [-5, 4, 1]]
            )
        ]
    }
}