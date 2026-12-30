Jane's talking moves

Motion capture: BEAT dataset (Liu et al.), https://huggingface.co/datasets/haiyangliu0/BEAT
Licence: Apache-2.0. Takes used: 7_sophie_1_1_1 and 9_miranda_1_1_1, eight 8-second parts.
Changed: retargeted to Jane's skeleton, legs and feet re-solved, smoothed, 15 keys a second.

retarget.py house/assets/jane_72.glb house/assets/talk.bin (needs numpy; pick.py first turns the .bvh in dl/ into .npz)

Yoga (house/assets/yoga.bin): from the yoga recordings in the $100,000 Unreal
project. webxr_export_yoga.py writes them as .glb from the project (Unreal's
Python), yoga.py puts them on Jane: her collar bones keep her shoulders wide,
her feet stay planted, her legs nearly straight in the wide trousers.
  python yoga.py house/assets/jane_72.glb <folder with the .glb> yoga.bin
