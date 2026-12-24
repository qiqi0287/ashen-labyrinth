from PIL import Image, ImageDraw, ImageFont
import os
ren=r'D:\软件工程设计\3D-Game-TermProject\tools\dania-maze\renders'
out=r'D:\软件工程设计\3D-Game-TermProject\tools\dania-maze\qa\final_renders_contact.jpg'
items=[
 ('DaniaMaze_v1_Aerial_Overlook.png','鸟瞰 · 低墙修订'),
 ('DaniaMaze_v1_TopDown_EEVEE.png','正交顶视'),
 ('DaniaMaze_v1_Perspective_SpireAvenue.png','南入口大道 · 核心塔'),
 ('DaniaMaze_v1_Perspective_Cistern.png','蓄水塔'),
 ('DaniaMaze_v1_Perspective_Foundry.png','熔炉'),
 ('DaniaMaze_v1_Perspective_Verdant.png','藤蔓温室'),
 ('DaniaMaze_v1_Perspective_Hive.png','巢穴喉道'),
 ('DaniaMaze_v1_Perspective_EvacGate.png','北撤离门'),
 ('DaniaMaze_v1_Perspective_Relay.png','信号塔'),
 ('QA_Scale_1_Bottleneck_G05.png','角色尺度 QA · G05 瓶颈'),
 ('QA_Scale_2_StandardCorridor.png','角色尺度 QA · 标准走廊'),
 ('QA_Scale_3_SpireAvenue.png','角色尺度 QA · 入口大道'),
]
cols=3; cw,ch=640,400; label_h=38
rows=(len(items)+cols-1)//cols
sheet=Image.new('RGB',(cols*cw, rows*(ch+label_h)),(235,235,235)); d=ImageDraw.Draw(sheet)
font=ImageFont.truetype(r'C:\Windows\Fonts\msyh.ttc',18)
for i,(fn,label) in enumerate(items):
    im=Image.open(os.path.join(ren,fn)).convert('RGB')
    im.thumbnail((cw-12,ch-8),Image.LANCZOS)
    x=(i%cols)*cw+(cw-im.width)//2
    y=(i//cols)*(ch+label_h)+(ch-im.height)//2
    sheet.paste(im,(x,y))
    d.rectangle([(i%cols)*cw,(i//cols)*(ch+label_h)+ch,(i%cols)*cw+cw,(i//cols)*(ch+label_h)+ch+label_h],fill=(245,245,245))
    d.text(((i%cols)*cw+12,(i//cols)*(ch+label_h)+ch+8),label,font=font,fill=(30,30,30))
sheet.save(out,quality=90,optimize=True,subsampling=1)
print('contact sheet',sheet.size)
