Jane's talking moves

Motion capture: BEAT dataset (Liu et al.), https://huggingface.co/datasets/haiyangliu0/BEAT
Licence: Apache-2.0. Takes used: 7_sophie_1_1_1 and 9_miranda_1_1_1, eight 8-second parts.
Changed: retargeted to Jane's skeleton, legs and feet re-solved, smoothed, 15 keys a second.

retarget.py house/assets/jane_72.glb house/assets/talk.bin (needs numpy; pick.py first turns the .bvh in dl/ into .npz)
