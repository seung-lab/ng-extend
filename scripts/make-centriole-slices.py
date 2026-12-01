import numpy as np, sys
from PIL import Image, ImageDraw
a=np.load('em_demo.npy').astype(float); lo=np.array([17200,25960,720])
CX,CY,H,F=17385,26098,70,260; Z0,N,COLS=737,24,6
B=(17393.2,26087.7,748.5);D=(17340.4,26123.7,742.5)
C=[(17404.8,26084.1,751.5),(17433.8,26075.1,761.5)]
p1,p2=np.percentile(a[CX-H-lo[0]:CX+H-lo[0],CY-H-lo[1]:CY+H-lo[1],Z0-lo[2]:Z0-lo[2]+N],(0.3,99.7))
W=Image.new('L',(F*COLS,F*(N//COLS)));T=Image.new('RGB',W.size)
for i in range(N):
    z=Z0+i
    s=a[CX-H-lo[0]:CX+H-lo[0],CY-H-lo[1]:CY+H-lo[1],z-lo[2]].T
    im=Image.fromarray(np.clip((s-p1)/(p2-p1)*255,0,255).astype(np.uint8)).resize((F,F),Image.LANCZOS)
    W.paste(im,((i%COLS)*F,(i//COLS)*F))
    t=im.convert('RGB');d=ImageDraw.Draw(t);d.text((4,4),str(z),fill=(255,255,0))
    def ring(x,y,r,c):
        k=F/(2*H);X=(x-CX+H)*k;Y=(y-CY+H)*k;R=r*k;d.ellipse((X-R,Y-R,X+R,Y+R),outline=c)
    if 739<=z<=744: ring(D[0],D[1],21,(224,96,96))
    if 745<=z<=749: ring(B[0]-4,B[1]+1,17,(245,209,66))
    if z>=751:
        f=(z+.5-C[0][2])/(C[1][2]-C[0][2]); ring(C[0][0]+f*(C[1][0]-C[0][0]),C[0][1]+f*(C[1][1]-C[0][1]),14,(124,255,178))
    T.paste(t,((i%COLS)*F,(i//COLS)*F))
W.save(sys.argv[1],quality=84); T.save('sheet3.png')
import os;print(os.path.getsize(sys.argv[1]),W.size)
